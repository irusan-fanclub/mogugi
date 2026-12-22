// A player who tested it says all four bullets count. The client asks for the damage of the talent skill once, which is one bullet (v175 0x142c57ab0,
// 0x142c59580); no packet shows what the server does.
const FOUR_BULLETS = '4 發依玩家實測回報；用戶端程式讀到的是單發，伺服器算法無封包可證';

export default {
  id: 7,
  others: ['magicAttack', 'alchemyFire', 'alchemyWater', 'alchemyWind', 'alchemyEarth'],
  sync: { kind: 'dualGun', column: 'var1' },
  rates: [
    { key: 'cross', name: '十字槍擊', skill: 54303, part: 'hit', code: 'SkillVar2:54303', circle: 'circleCross' },
    { key: 'bulletHit', name: '彈雨（每發）', short: '彈雨 每發', skill: 54307, part: 'hit', code: 'SkillVar2:54307', darkErg: 1, weapon: 'bullet', fromClient: true },
    { key: 'bulletCap', name: '彈雨（倍率上限）', short: '彈雨 上限', skill: 54307, part: 'cap', code: 'SkillVar8:54307', circle: 'circleBulletCap', weapon: 'bullet', fromClient: true },
    { key: 'charge', name: '衝射（每發）', short: '衝射 每發', skill: 54306, part: 'hit', code: 'SkillVar2:54306', circle: 'circleCharge', erg: { set: 1, column: 'add_var2' }, weapon: 'charge', sets: { 125: 15, 167: 8, 184: 10 }, fromClient: true },
    { key: 'retreat', name: '退遠（每發）', short: '退遠 每發', skill: 54305, part: 'hit', code: 'SkillVar2:54305', circle: 'circleRetreat', fromClient: true },
    { key: 'artillery', name: '重裝武力', skill: 59121, part: 'hit', code: 'SkillVar3:59121', borrows: { from: ['cross'] } },
    { key: 'cannon', name: '毀滅砲擊', skill: 59122, part: 'hit', code: 'SkillVar3:59122', borrows: { from: ['charge'], name: '衝射', hits: 4, assumed: FOUR_BULLETS } },
    { key: 'scope', name: '死亡準星', skill: 59123, part: 'hit', code: 'SkillVar3:59123', borrows: { from: ['retreat'], name: '退遠', hits: 4, assumed: FOUR_BULLETS } },
  ],
  circles: {
    circleCross: 'SkillVar2:54303', circleBulletCap: 'SkillVar8:54307', circleCharge: 'SkillVar2:54306', circleRetreat: 'SkillVar2:54305',
    circleFrenzy: 'SkillVar1:54402', // seconds of 雙槍射擊, only for the command
  },
  highlights: ['balance', 'armorPierce', 'finalDamage', 'weapon', 'circles'],
  command: 'gunslinger',
};
