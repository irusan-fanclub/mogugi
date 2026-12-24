// The fist skills are multiplied by the bonus of 精通連續技能: the rank and the sync up to the limit of the sync, then the erg, reforges, runes and sets.
// How the parts combine follows the Korean calculator hatsu-mabinogi.com (2026-12-24) with tw numbers. What a knuckle has by itself is 45 to 80 there and
// in the command of 普洛貓, and 25 to 50 in the tw files (knuckle_chain_damage). The tw files count here.
const LEFT_OUT = ['狂怒意志', '裝備重裝甲時第 3 階段的傷害減少'];
const FACTORS = ['mastery', 'dark', 'absolute'];

export default {
  id: 10,
  name: '狂怒鬥士',
  support: 'trial',
  korean: true,
  others: ['magicAttack', 'alchemyFire', 'alchemyWater', 'alchemyWind', 'alchemyEarth'],
  holds: ['knuckle'],
  rates: [
    { key: 'punch', name: '突拳', skill: 24101, part: 'hit', code: 'SkillVar1:24101', circle: 'circlePunch', factors: FACTORS, brief: false, leftOut: LEFT_OUT },
    { key: 'charging', name: '導電拳擊', skill: 24102, part: 'hit', code: 'SkillVar1:24102', circle: 'circleCharging', factors: ['charged', ...FACTORS], brief: false },
    { key: 'uppercut', name: '螺旋勾拳', skill: 24201, part: 'hit', code: 'SkillVar1:24201', circle: 'circleUppercut', factors: FACTORS, brief: false },
    { key: 'somersault', name: '翻筋斗', skill: 24202, part: 'hit', code: 'SkillVar1:24202', circle: 'circleSomersault', factors: FACTORS, brief: false },
    { key: 'dropkick', name: '飛踢', skill: 24301, part: 'hit', code: 'SkillVar1:24301', circle: 'circleDropkick', weapon: 'dropkick', sets: { 127: 15 }, factors: FACTORS, brief: false },
    { key: 'pounding', name: '猛烈突擊', skill: 24302, part: 'hit', code: 'SkillVar1:24302', circle: 'circlePounding', weapon: 'pounding', factors: FACTORS, brief: false },
    { key: 'chain', name: '極限：連鎖重擊（前 3 次，每次）', short: '連鎖重擊 每次', source: '極限：連鎖重擊', skill: 59180, part: 'hit', code: 'SkillVar14:59180', factors: ['absolute'], relicVar: 10 },
    { key: 'chainLast', name: '極限：連鎖重擊（最後一擊）', short: '連鎖重擊 最後', skill: 59180, part: 'last', code: 'SkillVar14:59180', factors: ['absolute'], relicVar: 11, borrows: { from: ['punch'], part: ['var13', 100] } },
    { key: 'whirl', name: '極限：迴旋落擊', short: '迴旋落擊', skill: 59181, part: 'hit', code: 'SkillVar7:59181', factors: ['whirls', 'absolute'], borrows: { from: ['somersault'], part: ['var11', 100] } },
    { key: 'crush', name: '極限：破敵猛擊', short: '破敵猛擊', skill: 59182, part: 'hit', code: 'SkillVar5:59182', factors: ['absolute'], borrows: { from: ['pounding'], part: ['var10', 100] } },
    { key: 'gale', name: '疾風貫穿', skill: 59185, part: 'hit', code: 'SkillVar7:59185', factors: ['absolute'], borrows: { from: ['charging'], part: ['var10', 100] } },
    { key: 'split', name: '原力崩裂', skill: 59186, part: 'hit', code: 'SkillVar6:59186', factors: ['absolute'], borrows: { from: ['dropkick'], part: ['var8', 100] } },
    { key: 'final', name: '終結強襲（前 2 次，每次）', short: '終結強襲 每次', source: '終結強襲', skill: 59187, part: 'hit', code: 'SkillVar16:59187', factors: ['absolute'], borrows: { from: ['uppercut'], part: ['var14', 100] } },
    { key: 'finalLast', name: '終結強襲（最後一擊）', short: '終結強襲 最後', skill: 59187, part: 'last', code: 'SkillVar16:59187', factors: ['absolute'], borrows: { from: ['uppercut'], part: ['var14', 100] } },
  ],
  factors: {
    mastery: { name: '精通連續技能', skill: 24001, var: 'var1', race: true, code: 'SkillVar1:24001', erg: { set: 7, column: 'add_var2' }, weapon: 'chainDamage', sets: { 143: 1, 159: 20 },
      sync: { column: 'var7', cap: 'var8', text: /精通連續技能的連續技傷害增加量提升\s*\{6\}%\s*\(上限\s*\{7\}%\)/ } },
    charged: { name: '最大蓄力', skill: 24102, var: 'var5', whole: true },
    whirls: { name: '次數', times: 3 },
    dark: { name: '黑暗聚能', darkErg: 7 },
    // The user wants it in (2026-12-24). 15% for all skills with a knuckle, for 10 seconds, in the texts of 59185 to 59187; the calculator has it too.
    absolute: { name: '絕對狂怒', times: 1.15 },
  },
  circles: {
    circlePunch: 'SkillVar1:24101', circleCharging: 'SkillVar1:24102', circleUppercut: 'SkillVar1:24201', circleSomersault: 'SkillVar1:24202', circleDropkick: 'SkillVar1:24301', circlePounding: 'SkillVar1:24302',
  },
  ranking: [{ rows: ['crush'], name: '破敵猛擊', skill: 59182, attack: 'physical', holds: ['knuckle'] }],
  differs: ['極限：迴旋落擊本身的傷害算 3 次，台服說明沒有寫次數', '導電拳擊最大蓄力時 1.75 倍，台服說明沒有寫', '拳套本身的連續技傷害用台服的 25～50%，韓服工具是 45～80%'],
  conditions: '絕對狂怒發動中、導電拳擊以最大蓄力計算',
  highlights: ['balance', 'armorPierce'],
  color: '#d13a3a', emblem: 59187,
  command: 'fury',
};
