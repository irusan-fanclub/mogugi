// Not checked with damage: the later hits of act 7, act 9.
// 壯麗終曲: each of three puppets deals the first hit of act 7 (its text), so all that raises that rate counts three times. The echo puppet deals the last hit, which
// alone has the arcana sync (var13) and the relic; both are of the attack of the puppet, so the rates add up. The user confirms all of this; no damage was measured.
// 旋律衝擊 and 弦音編織 multiply the damage of the owner, not of the puppet (measured, iruneko puppet-damage.md; the user confirms 弦音編織); 間奏斬擊 is a share of act 4.
export default {
  id: 9,
  name: '旋律人偶師',
  support: 'ready',
  others: ['magicAttack', 'alchemyFire', 'alchemyWater', 'alchemyWind', 'alchemyEarth'],
  holds: ['handle'],
  rates: [
    { key: 'act1', name: '第一幕', skill: 54102, part: 'hit', code: 'SkillVar1:54102', circle: 'circleAct1' },
    { key: 'act2a', name: '第二幕（第 1 段）', short: '第二幕', skill: 54101, part: 'hit1', code: 'marionette_smash_damage', circle: 'circleAct2', weapon: 'act2', sets: { 128: 15 }, fromClient: true },
    { key: 'act2b', name: '第二幕（第 2 段）', short: '第二幕', skill: 54101, part: 'hit2', code: 'marionette_smash_damage', weapon: 'act2', sets: { 128: 15 }, fromClient: true },
    { key: 'act2c', name: '第二幕（第 3 段）', short: '第二幕', skill: 54101, part: 'hit3', code: 'marionette_smash_damage', weapon: 'act2', sets: { 128: 15 }, fromClient: true },
    { key: 'act4', name: '第四幕', skill: 54103, part: 'hit', code: 'SkillVar1:54103', circle: 'circleAct4' },
    { key: 'act6', name: '第六幕', skill: 54104, part: 'hit', code: 'SkillVar1:54104' },
    { key: 'act7First', name: '第七幕（首次被擊）', short: '第七幕 首擊', skill: 54105, part: 'first', code: 'SkillVar1:54105', circle: 'circleAct7', darkErg: 4, sets: { 233: 10 }, fromClient: true },
    { key: 'act7Rest', name: '第七幕（之後被擊）', short: '第七幕 之後', skill: 54105, part: 'rest' },
    { key: 'act9', name: '第九幕', skill: 54106, part: 'hit' },
    { key: 'strong', name: '重拍強音', skill: 59161, part: 'hit', code: 'SkillVar1:59161', borrows: { from: ['act2a', 'act2b', 'act2c'], name: '第二幕（三段合計）' } },
    { key: 'gait', name: '律動步伐（每次）', short: '律動步伐', skill: 59162, part: 'hit', code: 'SkillVar7:59162', borrows: { from: ['act1'] } },
    { key: 'shock', name: '旋律衝擊', skill: 53001, part: 'hit', code: 'SkillVar4:53001', circle: 'circleShock', fromClient: true },
    { key: 'weave', name: '弦音編織', skill: 59164, part: 'hit', code: 'SkillVar1:59164', borrows: { from: ['shock'] } },
    { key: 'interlude', name: '間奏斬擊', skill: 59165, part: 'hit', code: 'SkillVar5:59165', borrows: { from: ['act4'], how: 'share' } },
    { key: 'finale', name: '壯麗終曲', skill: 59163, part: 'hit', ownName: '最後一下另加',
      sync: { column: 'var13', text: /壯麗終曲回聲人偶攻擊時(?:\\n|\s)*追加角色傷害\{12\}%/ }, borrows: { from: ['act7First'], hits: 3, unit: '下' } },
  ],
  circles: { circleAct1: 'SkillVar1:54102', circleAct2: 'SkillVar1:54101', circleAct4: 'SkillVar1:54103', circleAct7: 'SkillVar1:54105', circleShock: 'SkillVar4:53001' },
  ranking: [{ rows: ['strong'], name: '重拍強音', skill: 59161, attack: 'puppet', holds: ['handle'] }],
  derived: ['puppetAttack', 'puppetCrit'],
  highlights: ['derived', 'balance'],
  color: '#d6559a', emblem: 59163,
};
