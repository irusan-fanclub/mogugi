// The efficiency of the four alchemy masteries raises the damage too.
const ALCHEMY = ['精通鍊金術'];
// Assumed: what the weapon and the sets add to a talent skill also counts in the part an arcana skill borrows.

// The sync levels do not say how their numbers combine. Assumed: one after the other, and the 30% is on 技能傷害 of the text of 流水射擊, not on the magnum shot in it.

export default {
  id: 4,
  name: '秘術遊俠',
  support: 'trial',
  sync: { kind: 'range', column: 'var13' },
  holds: ['bow', 'crossbow'],
  rates: [
    { key: 'magnum', name: '穿心箭', skill: 21002, part: 'hit', code: 'SkillVar1:21002', circle: 'circleMagnum', darkErg: [5, 6], weapon: 'magnum', weaponAdd: 'magnumAdd', sets: { 20: 15 }, leftOut: ['瞄準率與箭矢倍率'] },
    { key: 'crash', name: '爆裂箭（碎片）', short: '爆裂箭 碎片', skill: 22011, part: 'shard', code: 'SkillVar2:22011', weapon: 'crash', weaponAdd: 'crashAdd', sets: { 124: 15, 155: 8, 196: 10 } },
    { key: 'burst', name: '爆炎箭（每次）', short: '爆炎箭', skill: 59060, part: 'hit', code: 'SkillVar2:59060', borrows: { from: ['crash'], name: '爆裂箭碎片' } },
    { key: 'stream', name: '流水射擊（蓄力最大）', short: '流水射擊', skill: 59061, part: 'full', code: 'SkillVar5:59061', borrows: { from: ['magnum'] } },
    { key: 'boundary', name: '界線之力', skill: 59062, part: 'hit', code: 'SkillVar2:59062' },
    { key: 'shrapnel', name: '霰彈射擊（每次）', short: '霰彈射擊', skill: 59063, part: 'hit', code: 'SkillVar1:59063' }, // every 3 seconds
    { key: 'triple', name: '三重極限（一般）', short: '三重極限 一般', skill: 59064, part: 'hit', code: 'SkillVar3:59064', oghamCode: 'SkillVar6:59064', relicVar: 3, leftOut: ALCHEMY },
    { key: 'tripleFinal', name: '三重極限（終結）', short: '三重極限 終結', skill: 59064, part: 'final', code: 'SkillVar4:59064', oghamCode: 'SkillVar6:59064', relicVar: 4, leftOut: ALCHEMY },
  ],
  boosts: [
    { column: 'var4', keys: ['triple', 'tripleFinal'], text: /三重極限傷害增加\{3\}%/ },
    { column: 'var8', keys: ['stream'], text: /流水射擊充電最大時傷害增加\{7\}%/ },
    { column: 'var9', text: /弓術才能及秘術遊俠技能傷害增加\{8\}%/ },
  ],
  circles: { circleMagnum: 'SkillVar1:21002' },
  ranking: [{ rows: ['stream'], name: '流水射擊', skill: 59061, attack: 'physical', holds: ['bow', 'crossbow'] }],
  highlights: ['balance', 'armorPierce'],
  color: '#e8772e', emblem: 59061,
  command: 'archer',
};
