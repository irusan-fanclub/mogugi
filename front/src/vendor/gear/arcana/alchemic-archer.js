const ALCHEMY = '四種精通鍊金術的效率會再提高傷害，沒有算進去';

export default {
  id: 4,
  sync: { kind: 'range', column: 'var13' },
  rates: [
    { key: 'magnum', name: '穿心箭', skill: 21002, part: 'hit', code: 'SkillVar1:21002', circle: 'circleMagnum', darkErg: [5, 6], weapon: 'magnum', weaponAdd: 'magnumAdd', sets: { 20: 15 }, note: '瞄準率與箭矢的倍率另計' },
    { key: 'crash', name: '爆裂箭（碎片）', short: '爆裂箭 碎片', skill: 22011, part: 'shard', code: 'SkillVar2:22011', weapon: 'crash', weaponAdd: 'crashAdd', sets: { 124: 15, 155: 8, 196: 10 }, note: '每個碎片的倍率' },
    { key: 'burst', name: '爆炎箭', skill: 59060, part: 'hit', code: 'SkillVar2:59060', note: '攻擊 3 次，每次的倍率', borrows: { from: ['crash'], name: '爆裂箭碎片', assumed: '武器與套裝的加成也套用在借來的部分' } },
    { key: 'stream', name: '流水射擊（蓄力最大）', short: '流水射擊', skill: 59061, part: 'full', code: 'SkillVar5:59061', borrows: { from: ['magnum'], assumed: '武器與套裝的加成也套用在借來的部分' } },
    { key: 'boundary', name: '界線之力', skill: 59062, part: 'hit', code: 'SkillVar2:59062' },
    { key: 'shrapnel', name: '霰彈射擊', skill: 59063, part: 'hit', code: 'SkillVar1:59063', note: '每 3 秒一次的倍率' },
    { key: 'triple', name: '三重極限（一般）', short: '三重極限 一般', skill: 59064, part: 'hit', code: 'SkillVar3:59064', oghamCode: 'SkillVar6:59064', relicVar: 3, pending: ALCHEMY },
    { key: 'tripleFinal', name: '三重極限（終結）', short: '三重極限 終結', skill: 59064, part: 'final', code: 'SkillVar4:59064', oghamCode: 'SkillVar6:59064', relicVar: 4, pending: ALCHEMY },
  ],
  circles: { circleMagnum: 'SkillVar1:21002' },
  highlights: ['balance', 'armorPierce', 'finalDamage', 'weapon', 'circles'],
  command: 'archer',
};
