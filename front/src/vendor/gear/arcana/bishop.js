export default {
  id: 2,
  name: '聖詠者',
  support: 'trial',
  headline: ['magicAttack'],
  // Which weapon in the main hand is for what, said by the player who asked for this.
  styles: { healingWand: 'debuff', instrument: 'music' },
  // Without the ego weapon out there is only 淨化的鼓動 to raise the discord. Songs count as 天籟.
  ranking: [
    { key: 'discord', style: ['discord:both', 'discord:pulse'], at: 3, unit: '', name: '音波的洗禮破保', skill: 59009, what: '減少的保護（5 層）', holds: ['healingWand'] },
    { key: 'battle', style: ['battleMax'], at: 2, name: '戰場的序曲最大傷害', skill: 53101, what: '天籟', holds: ['instrument'] },
    { key: 'vivace', style: ['vivaceMagic'], at: 2, name: '活潑板魔法攻擊力', skill: 53103, what: '天籟', holds: ['instrument'] },
    { key: 'march', style: ['marchMove'], at: 2, name: '進行曲移動速度', skill: 53106, what: '天籟', holds: ['instrument'] },
  ],
  circles: { battleTime: 'SkillVar3:53101', vivaceTime: 'SkillVar3:53103', marchTime: 'SkillVar3:53106' },
  sync: { kind: 'magic', column: 'var17' },
  color: '#ef58d3', emblem: 59000,
};
