// 猛擊 is taken from its fifth hit on. The numbers of both held weapons add up, and what one-handed or two-handed weapons raise goes by the main hand.
// How the parts combine follows the Korean calculator hatsu-mabinogi.com (2026-12-24) with tw numbers (its 猛擊 starts from 720%, the tw text says 700%).
// It has no erg for 旋風擺蓮腿, which adds as before.
const HANDS = ['one', 'two'];
const SMASH_SETS = { 11: 15, 193: 10, 231: 15 };

export default {
  id: 1,
  name: '元素騎士',
  support: 'trial',
  korean: true,
  others: ['alchemyFire', 'alchemyWater', 'alchemyWind', 'alchemyEarth'],
  sync: { kind: 'melee', hands: HANDS, column: 'var1', share: { column: 'var6', text: /魔法攻擊力的\{5\}%[\s\S]*?最多 *(\d+)/ } },
  holds: HANDS,
  rates: [
    { key: 'bash', name: '猛擊（第 5 擊起）', short: '猛擊', skill: 20019, part: 'fifth', circle: 'circleBash', darkErg: [12, 14], bothHands: true, sets: { 50: 10, 145: 10, 194: 15, 195: 10 }, factors: ['bashDamage', 'stack'], leftOut: ['精靈武器的猛擊傷害增加'] },
    { key: 'smash', name: '重擊', skill: 20002, part: 'hit', code: 'SkillVar1:20002', circle: 'circleSmash', erg: { set: 12, column: 'add_var2' }, darkErg: [11, 15, 16], bothHands: true, sets: SMASH_SETS, weaponSetsOnly: true, factors: ['smashDamage', 'twoHand', 'smashFinal', 'stack'] },
    { key: 'windmill', name: '旋風擺蓮腿', skill: 22001, part: 'hit', code: 'SkillVar1:22001', erg: { set: 13, column: 'add_var2' }, darkErg: 13, bothHands: true, setsAdd: { 28: 30 }, sets: { 120: 15, 188: 10, 230: 20 }, factors: ['stack'], brief: false },
    { key: 'leap', name: '躍擊', skill: 20012, part: 'hit', code: 'SkillVar4:20012', weapon: 'downAttack', sets: { 12: 15 }, factors: ['stack'], brief: false },
    { key: 'rush', name: '破陣突圍', skill: 59028, part: 'hit', code: 'SkillVar3:59028', borrows: { from: ['bash'], name: '猛擊' } },
    { key: 'flame', name: '火焰躍擊', skill: 59024, part: 'hit', code: 'SkillVar2:59024', relicVar: 2, borrows: { from: ['leap'] } },
    { key: 'flameInfused', name: '火焰躍擊（注魔另加）', short: '火焰躍擊', skill: 59024, part: 'infused', relicVar: 5 },
    { key: 'ice', name: '寒冰旋風', skill: 59025, part: 'hit', code: 'SkillVar7:59025', relicVar: 7, borrows: { from: ['windmill'] } },
    { key: 'iceInfused', name: '寒冰旋風（注魔另加）', short: '寒冰旋風', skill: 59025, part: 'infused', relicVar: 10 },
    { key: 'iceTick', name: '寒冰旋風（注魔持續傷害）', short: '寒冰旋風', skill: 59025, part: 'tick', relicVar: 12, factors: ['ticks'] },
    { key: 'lightning', name: '閃電雷擊', skill: 59026, part: 'hit', code: 'SkillVar2:59026', relicVar: 2, borrows: { from: ['smash'] } },
    { key: 'lightningInfused', name: '閃電雷擊（注魔另加）', short: '閃電雷擊', skill: 59026, part: 'infused', relicVar: 6 },
    { key: 'lightningFrozen', name: '閃電雷擊（注魔，冰凍的敵人）', short: '閃電雷擊', skill: 59026, part: 'frozen', relicVar: 7 },
    { key: 'guard', name: '高級防禦（最高）', skill: 59023, part: 'most', brief: false },
  ],
  factors: {
    bashDamage: { name: '猛擊傷害', weapon: 'bash', bothHands: true, sync: { column: 'var13', holds: ['one'], text: /猛擊傷害增加\{12\}%/ } },
    // The set of the weapon itself is not in this sum: it multiplies.
    smashDamage: { name: '重擊傷害', weapon: 'smash', bothHands: true, sets: SMASH_SETS, apart: true },
    twoHand: { name: '雙手武器', skill: 20002, var: 'var4', holds: ['two'], sync: { column: 'var14', text: /重擊傷害增加\{13\}%/ } },
    smashFinal: { name: '重擊最終傷害', weapon: 'smashFinal' },
    stack: { name: '猛擊疊加', skill: 20019, var: 'var18' },
    ticks: { name: '次數', times: 3 },
  },
  circles: {
    circleBash: 'SkillVar12:20019', circleSmash: 'SkillVar1:20002',
    circleRage: 'SkillVar3:20018', // 憤怒衝擊, only for the command
  },
  highlights: ['balance', 'armorPierce'],
  ranking: [
    { rows: ['rush'], name: '破陣突圍', skill: 59028, attack: 'physical', holds: HANDS },
    { rows: ['lightning', 'lightningInfused', 'lightningFrozen'], name: '閃電雷擊', skill: 59026, attack: 'physical', holds: HANDS },
  ],
  unsure: ['旋風擺蓮腿的聚能效果', '高級防禦'],
  conditions: '猛擊疊加到第 5 次、秘法技能都有注魔、閃電雷擊打中冰凍的敵人、寒冰旋風的持續傷害算 3 次',
  color: '#8a9bb0', emblem: 59026,
  command: 'knight',
};
