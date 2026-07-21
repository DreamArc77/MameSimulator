/* ═══ MAME·SIM — 游戏库清单 ═══
   加游戏：把 zip 放进 games/，在这里加一条记录即可。
   label 用于卡带封面自绘，core 为推荐核心（可选）。 */
export const GAMES = [
  {
    id: 'kof97',
    title: "THE KING OF FIGHTERS '97",
    label: 'KOF 97',
    year: '1997 · SNK',
    file: 'games/kof97.zip',
    color: '#e5383b',
    color2: '#ffd257',
    core: 'mame2003_plus',
  },
  {
    id: 'hook',
    title: 'HOOK',
    label: 'HOOK',
    year: '1992 · IREM',
    file: 'games/hook.zip',
    color: '#118ab2',
    color2: '#06d6a0',
    core: 'mame2003_plus',
  },
];
