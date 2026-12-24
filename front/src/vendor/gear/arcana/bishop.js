export default {
  id: 2,
  name: '聖詠者',
  support: 'ready',
  headline: ['magicAttack'],
  // The titles of the overview are those of the gear with the most healing.
  figures: [{ key: 'healing', part: 'debuff', label: '治癒效果', unit: '%', forGear: true }, { key: 'barrier', part: 'debuff', label: '生命的帳幕傷害減少率', unit: '%' }],
  party: { music: ['battle', 'vivace', 'march'], debuff: ['discord'] },
  // Without the ego weapon out there is only 淨化的鼓動 to raise the discord. Songs count as 天籟.
  ranking: [
    { key: 'discord', part: 'debuff', keys: ['discord:both', 'discord:pulse'], at: 1, unit: '', name: '音波的洗禮破保', skill: 59009, what: '減少的保護（5 層）', holds: ['healingWand'] },
    { key: 'battle', part: 'music', keys: ['battleMax'], at: 2, name: '戰場的序曲最大傷害', skill: 53101, what: '天籟', holds: ['instrument'] },
    { key: 'vivace', part: 'music', keys: ['vivaceMagic'], at: 2, name: '活潑板魔法攻擊力', skill: 53103, what: '天籟', holds: ['instrument'] },
    { key: 'march', part: 'music', keys: ['marchMove'], at: 2, name: '進行曲移動速度', skill: 53106, what: '天籟', holds: ['instrument'] },
  ],
  circles: { battleTime: 'SkillVar3:53101', vivaceTime: 'SkillVar3:53103', marchTime: 'SkillVar3:53106' },
  sync: { kind: 'magic', column: 'var17' },
  color: '#ef58d3', emblem: 59000,
};
