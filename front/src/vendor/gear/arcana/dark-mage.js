// Rates of the magic attack. The mastery of the element, the sync with the dark erg, and the relic multiply; an arcana skill adds the talent skill as it is
// with all of its own. How the parts combine follows the Korean calculator hatsu-mabinogi.com (2026-12-24) with tw numbers; it only has the largest rates.
// 潛伏點燃 takes 800% of the whole rate of 信念解放 there and in the tw text. Copies of the calculator from before (noginogi) take only what raises 信念解放.
const TALENT = /魔法才能(和縛魂者)?技能傷害增加/;
const ARCANA = /魔法才能和縛魂者技能傷害增加/;
const wandOr = (text) => [{ column: 'var17', holds: ['wand'], text }, { column: 'var18', holds: ['staff'], text }];
const MIDDLE = { weapon: 'intermediate', sets: { 137: 15, 154: 8, 200: 10 }, brief: false };
const LEFT_OUT = ['稱號與附魔的屬性魔法傷害', '迷迭香手套的冰魔法加成', '寒冰送葬遺物延長的時間', '破碎、終焉集魔杖的屬性精通', '精通黑闇', '精通火、冰、雷魔法強化套裝'];
/** Rows of the largest and the smallest rate of a skill. both: what they share; max, min: what is of one. */
const pair = (key, name, both, max, min) => [
  { ...both, key, name: `${name}（最大）`, short: name, source: `${name}（最大）`, part: 'max', ...max },
  { ...both, key: `${key}Min`, name: `${name}（最小）`, source: `${name}（最小）`, part: 'min', ...min, brief: false },
];

export default {
  id: 3,
  name: '縛魂者',
  support: 'trial',
  korean: true,
  headline: ['magicAttack'],
  others: ['alchemyFire', 'alchemyWater', 'alchemyWind', 'alchemyEarth'],
  holds: ['wand', 'staff'],
  rates: [
    ...pair('fireball', '火球', { skill: 30202, ...MIDDLE, factors: ['middle', 'fire', 'talent'], leftOut: LEFT_OUT }, { code: 'SkillVar2:30202', circle: 'circleFireball' }, { code: 'SkillVar1:30202' }),
    ...pair('iceSpear', '冰刃', { skill: 30302, ...MIDDLE, factors: ['middle', 'ice', 'talent'] }, { code: 'SkillVar2:30302' }, { code: 'SkillVar1:30302' }),
    ...pair('thunder', '雷擊', { skill: 30102, ...MIDDLE, weapon: ['intermediate', 'thunder'], factors: ['strikes', 'middle', 'lightning', 'talent'] }, { code: 'SkillVar2:30102', circle: 'circleThunder' }, { code: 'SkillVar1:30102' }),
    ...pair('bolt', '雷矢', { skill: 30101, factors: ['boltDamage', 'talent'], also: { 'SkillVar3:30101': '雷矢魔杖影響力' }, brief: false }, { code: 'SkillVar2:30101', circle: 'circleBolt' }, { code: 'SkillVar1:30101' }),
    { key: 'firebolt', name: '火焰（最大）', source: '火焰（最大）', skill: 30201, part: 'max', code: 'SkillVar2:30201', circle: 'circleFirebolt', factors: ['charges', 'fireboltDamage', 'talent'], brief: false },
    // Both bolts at their fullest, then 85% of 130% and what raises the combination.
    { key: 'compose', name: '火雷（箭系組合魔法）', short: '火雷', source: '箭系組合魔法', skill: 30453, part: 'hit', code: 'SkillVar1:30453', circle: 'circleCompose', weapon: 'bolt', sets: { 126: 15, 151: 8, 201: 10 }, factors: ['composed', 'composeErg'],
      borrows: { from: ['firebolt', 'bolt'], name: '火焰＋雷矢', how: 'share' }, leftOut: ['稱號的箭系組合魔法傷害', '強化火焰套裝', '屬性相符魔杖的 0.2%'] },
    { key: 'release', name: '信念解放', skill: 27012, part: 'hit', code: 'SkillVar1:27012', circle: 'circleRelease', holds: ['chainBlade'], brief: false },
    ...pair('flame', '龍焰', { skill: 59040, relicTimes: true, factors: ['fire', 'arcana', 'linked', 'flameRelic'] }, { code: 'SkillVar3:59040', borrows: { from: ['fireball'], name: '火球', factors: ['linked', 'flameRelic'] } },
      { borrows: { from: ['fireballMin'], name: '火球', factors: ['linked', 'flameRelic'] } }),
    ...pair('chain', '暗雷連結', { skill: 59041, relicTimes: true, factors: ['lightning', 'arcana', 'chainRelic'] }, { code: 'SkillVar4:59041', borrows: { from: ['bolt'], name: '雷矢', factors: ['boltLinked', 'chainRelic'] } }, { borrows: { from: ['boltMin'], name: '雷矢', factors: ['boltLinked', 'chainRelic'] } }),
    ...pair('storm', '寒冰送葬', { skill: 59042, relicVar: 3, factors: ['ice', 'arcana'] }, { code: 'SkillVar3:59042', borrows: { from: ['iceSpear'], name: '冰刃' } }, { relicVar: 2, borrows: { from: ['iceSpearMin'], name: '冰刃' } }),
    ...pair('ignition', '潛伏點燃', { skill: 59047, factors: ['fire', 'arcana'], borrows: { from: ['release'], part: ['var4', 100], factors: ['fire', 'arcana'] } }, { code: 'SkillVar3:59047' }, {}),
  ],
  factors: {
    middle: { name: '聚能中級魔法', erg: { set: 9, column: 'add_var3' } },
    fire: { name: '精通火魔法', skill: 30016, var: 'var1', code: 'SkillVar1:30016', sets: { 139: 15, 243: 5 } },
    ice: { name: '精通冰魔法', skill: 30017, var: 'var1', code: 'SkillVar1:30017', sets: { 139: 15, 243: 5 } },
    lightning: { name: '精通雷魔法', skill: 30018, var: 'var1', code: 'SkillVar1:30018', sets: { 139: 15, 243: 5 } },
    // Five strikes, the last one twice.
    strikes: { name: '最大蓄力', times: 6 },
    // The mastery of the element and of bolts, the 28% of the fullest cast, and 150% that only the calculator tells.
    boltDamage: { name: '雷矢傷害', skill: 30101, var: 'var4', fixed: { 蓄力: 150 }, plus: ['lightning', 'boltMastery'] },
    boltMastery: { name: '精通箭系魔法', skill: 30019, var: 'var1', code: 'SkillVar1:30019' },
    // Five charges, and 1.25 times with all five.
    charges: { name: '5 次蓄力', times: 6.25 },
    fireboltDamage: { name: '火焰傷害', fixed: { 蓄力: 150 }, plus: ['fire', 'boltMastery'] },
    composed: { name: '兩種箭合計', skill: 30453, var: 'var2', scale: 100, whole: true },
    composeErg: { name: '聚能箭系組合魔法', erg: { set: 8, column: 'add_var3' } },
    linked: { name: '暗雷連結中', skill: 59041, var: 'var11', scale: 100 },
    boltLinked: { name: '暗雷連結中', skill: 59041, var: 'var8', scale: 100 },
    talent: { name: '秘法同步與黑暗聚能', darkErg: [8, 9], sync: wandOr(TALENT) },
    arcana: { name: '秘法同步', sync: wandOr(ARCANA) },
    flameRelic: { name: '遺物', relic: 59040 },
    chainRelic: { name: '遺物', relic: 59041 },
  },
  circles: {
    circleFireball: 'SkillVar2:30202', circleThunder: 'SkillVar2:30102', circleRelease: 'SkillVar1:27012', circleBolt: 'SkillVar2:30101',
    circleCompose: 'SkillVar1:30453', circleFirebolt: 'SkillVar2:30201', // only for the command
  },
  ranking: [
    { rows: ['compose'], name: '火雷', skill: 30453, attack: 'magic', holds: ['wand', 'staff'] },
    { rows: ['thunder'], name: '雷擊', skill: 30102, attack: 'magic', holds: ['wand', 'staff'] },
    { rows: ['flame'], name: '龍焰', skill: 59040, attack: 'magic', holds: ['wand', 'staff'] },
  ],
  sync: { kind: 'magic', column: 'var19' },
  unsure: ['所有技能的最小倍率'],
  differs: ['雷矢與火焰最大蓄力另加 150%，台服說明沒有寫'],
  conditions: '火球、雷擊、雷矢、火焰以最大蓄力計算（雷擊是五道落雷，最後一道 2 倍），龍焰在暗雷連結使用中施放，暗雷連結與寒冰送葬為每次傷害',
  color: '#8456cf', emblem: 59040,
  command: 'mage',
};
