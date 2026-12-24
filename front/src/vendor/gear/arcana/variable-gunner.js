// A player who tested it says all four bullets count. The client asks for the damage of the talent skill once, which is one bullet (v175 0x142c57ab0,
// 0x142c59580); no packet shows what the server does.
const BULLETS = 4;

export default {
  id: 7,
  name: '幻變槍手',
  support: 'trial',
  others: ['magicAttack', 'alchemyFire', 'alchemyWater', 'alchemyWind', 'alchemyEarth'],
  sync: { kind: 'dualGun', column: 'var1' },
  holds: ['dualGun'],
  rates: [
    { key: 'cross', name: '十字槍擊', skill: 54303, part: 'hit', code: 'SkillVar2:54303', circle: 'circleCross' },
    { key: 'bulletHit', name: '彈雨（每發）', short: '彈雨 每發', skill: 54307, part: 'hit', code: 'SkillVar2:54307', darkErg: 1, weapon: 'bullet', fromClient: true },
    { key: 'bulletCap', name: '彈雨（倍率上限）', short: '彈雨 上限', skill: 54307, part: 'cap', code: 'SkillVar8:54307', circle: 'circleBulletCap', weapon: 'bullet', fromClient: true },
    { key: 'charge', name: '衝射（每發）', short: '衝射 每發', skill: 54306, part: 'hit', code: 'SkillVar2:54306', circle: 'circleCharge', erg: { set: 1, column: 'add_var2' }, weapon: 'charge', sets: { 125: 15, 167: 8, 184: 10 }, fromClient: true },
    { key: 'retreat', name: '退遠（每發）', short: '退遠 每發', skill: 54305, part: 'hit', code: 'SkillVar2:54305', circle: 'circleRetreat', fromClient: true },
    { key: 'artillery', name: '重裝武力', skill: 59121, part: 'hit', code: 'SkillVar3:59121', borrows: { from: ['cross'] } },
    { key: 'cannon', name: '毀滅砲擊', skill: 59122, part: 'hit', code: 'SkillVar3:59122', borrows: { from: ['charge'], name: '衝射', hits: BULLETS } },
    { key: 'scope', name: '死亡準星', skill: 59123, part: 'hit', code: 'SkillVar3:59123', borrows: { from: ['retreat'], name: '退遠', hits: BULLETS } },
    // No damage but what the target takes more. The cap is meant without the weapon, whose bonus comes after it; the Korean calculator has it so too, times 1.1 that no tw text tells.
    { key: 'eye', name: '槍手之眼（增傷率）', skill: 59124, part: 'raise', brief: false, borrows: { from: ['bulletCap'], name: '彈雨上限（不含武器加成）', how: 'share', ownWeapon: false } },
  ],
  // borrowed: arcana skills only, with the talent skill in them. Assumed from the text; no damage was measured.
  boosts: [{ column: 'var4', keys: ['artillery', 'cannon', 'scope'], borrowed: true, text: /幻變槍手技能傷害增加\{3\}%/ }],
  circles: {
    circleCross: 'SkillVar2:54303', circleBulletCap: 'SkillVar8:54307', circleCharge: 'SkillVar2:54306', circleRetreat: 'SkillVar2:54305',
    circleFrenzy: 'SkillVar1:54402', // seconds of 雙槍射擊, only for the command
  },
  ranking: [
    { rows: ['cannon'], name: '毀滅砲擊', skill: 59122, attack: 'physical', holds: ['dualGun'] },
    { rows: ['eye'], name: '槍手之眼', skill: 59124, what: '增傷率', holds: ['dualGun'] },
  ],
  highlights: ['balance', 'armorPierce'],
  color: '#5b7cfa', emblem: 59121,
  command: 'gunslinger',
};
