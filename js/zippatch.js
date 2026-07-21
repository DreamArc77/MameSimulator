/* ═══════════════════════════════════════════════════════════
   MAME·SIM — zip 内 BIOS 别名修补（零依赖）
   背景：MAME 2003-Plus 的 NeoGeo 驱动按 2003 年代的命名查找
   BIOS 文件（sfix.sfx / mame.sm1 / mamelo.lo），而现代 ROM set
   里是 sfix.sfix / sm1.sm1 / 000-lo.lo。缺文件时核心直接卸载，
   玩家只看到 RetroArch 菜单。
   做法：解析 zip，若发现新命名存在而旧命名缺失，则追加旧命名
   条目（共享同一份压缩数据，无需重新压缩），前端透明完成。
   ═══════════════════════════════════════════════════════════ */

const BIOS_ALIASES = [
  // [源(新命名), 别名(MAME2003 旧命名)]
  ['sfix.sfix', 'sfix.sfx'],
  ['sm1.sm1',   'mame.sm1'],
  ['000-lo.lo', 'mamelo.lo'],
];

/* ── 最小 zip 解析（EOCD + 中央目录） ── */
function parseZip(buf) {
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = dv.byteLength - 22; i >= Math.max(0, dv.byteLength - 22 - 65536); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a zip');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);

  const entries = [];
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('bad central dir');
    const method     = dv.getUint16(p + 10, true);
    const crc        = dv.getUint32(p + 16, true);
    const compSize   = dv.getUint32(p + 20, true);
    const uncompSize = dv.getUint32(p + 24, true);
    const nameLen    = dv.getUint16(p + 28, true);
    const extraLen   = dv.getUint16(p + 30, true);
    const cmtLen     = dv.getUint16(p + 32, true);
    const lho        = dv.getUint32(p + 42, true);
    const name       = new TextDecoder().decode(new Uint8Array(buf, p + 46, nameLen));

    // 本地头的 name/extra 长度以本地头为准，压缩数据紧随其后
    const dataStart = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);

    entries.push({ name, method, crc, compSize, uncompSize, dataStart });
    p += 46 + nameLen + extraLen + cmtLen;
  }
  return entries;
}

/* ── 重写 zip：本地头+压缩数据原样搬运，重建中央目录 ── */
function buildZip(srcBuf, entries) {
  const enc = new TextEncoder();
  const u16 = v => new Uint8Array([v & 255, (v >> 8) & 255]);
  const u32 = v => new Uint8Array([v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255]);

  const chunks = [];
  const central = [];
  let offset = 0;

  for (const e of entries) {
    const nameBytes = enc.encode(e.name);
    central.push({ e, nameBytes, offset });
    chunks.push(
      u32(0x04034b50), u16(20), u16(0x0800), u16(e.method), u16(0), u16(0),
      u32(e.crc), u32(e.compSize), u32(e.uncompSize),
      u16(nameBytes.length), u16(0),
      nameBytes,
      new Uint8Array(srcBuf, e.dataStart, e.compSize),
    );
    offset += 30 + nameBytes.length + e.compSize;
  }

  const cdStart = offset;
  for (const { e, nameBytes, offset: off } of central) {
    chunks.push(
      u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(e.method), u16(0), u16(0),
      u32(e.crc), u32(e.compSize), u32(e.uncompSize),
      u16(nameBytes.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(off),
      nameBytes,
    );
    offset += 46 + nameBytes.length;
  }
  chunks.push(
    u32(0x06054b50), u16(0), u16(0),
    u16(central.length), u16(central.length),
    u32(offset - cdStart), u32(cdStart), u16(0),
  );
  return new Blob(chunks);
}

/**
 * 若 zip 内存在新式 NeoGeo BIOS 而缺 MAME2003 旧命名，返回修补后的 File；
 * 否则返回原 File。
 */
export async function patchNeoGeoBios(file) {
  const buf = await file.arrayBuffer();
  let entries;
  try { entries = parseZip(buf); } catch { return file; }

  const names = new Set(entries.map(e => e.name.toLowerCase()));
  const todo = BIOS_ALIASES.filter(([src, alias]) => names.has(src) && !names.has(alias));
  if (todo.length === 0) return file;   // 非 NeoGeo set 或旧命名已齐

  for (const [src, alias] of todo) {
    const srcEntry = entries.find(e => e.name.toLowerCase() === src);
    entries.push({ ...srcEntry, name: alias });
  }
  return new File([buildZip(buf, entries)], file.name, { type: file.type });
}
