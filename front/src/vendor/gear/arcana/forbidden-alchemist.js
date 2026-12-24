// Rates of the alchemy damage: a talent skill of the damage of its element, an arcana skill of the mean of the four, with the talent skill in it.
// How the parts combine follows the Korean calculator hatsu-mabinogi.com (2026-12-24) with tw numbers; it only has the largest rates.
// 召喚噩夢 with four energies is 1260% there and 480% in the tw text. Its 1.55 of a mastery is 10% of the skill, 10% of a cylinder (AlchemyElementalBonus) and 35% nobody tells.
const mastery = (name, skill) => ({ name, skill, var: 'var1', code: `SkillVar1:${skill}`, fixed: { 其他: 45 } });
/** What the formula of 元素組合 adds: four crystals, and the herb of the element (var) with the mandrake (var5). */
const formula = (name, source, skill, variable, scale, by, herb) => ({ name, source, skill, var: variable, scale, code: `SkillVar${variable.slice(3)}:${skill}`, grows: { by, skill: 59140, vars: [herb, 'var5'] } });
const TALENT = ['resonance', 'dark'];

export default {
  id: 8,
  name: '禁忌鍊金士',
  support: 'trial',
  korean: true,
  headline: ['alchemyFire', 'alchemyWater', 'alchemyWind', 'alchemyEarth'],
  others: ['magicAttack'],
  holds: ['cylinder'],
  rates: [
    { key: 'water', name: '水炮', skill: 35004, part: 'max', code: 'SkillVar2:35004', circle: 'circleWaterCannon', sets: { 18: 15 }, factors: ['full', 'water', 'rain', ...TALENT],
      leftOut: ['稱號與附魔的屬性鍊金術效率', '戰鬥鍊金術強化與屬性精通強化套裝', '盾牌鋼瓶的元素波動加成', '聚能縮短的火焰噴射傷害週期', '元素組合的歐甘組合'] },
    { key: 'flamer', name: '火焰噴射', skill: 35008, part: 'max', code: 'SkillVar2:35008', fixed: { 對應鋼瓶: 30 }, sets: { 17: 15 }, factors: ['charges', 'fire', 'duration', ...TALENT] },
    { key: 'heat', name: '高壓火爆', skill: 35014, part: 'max', code: 'SkillVar2:35014', circle: 'circleHeatBuster', fixed: { 對應鋼瓶: 30, 壓力: 100 }, factors: ['fire', 'wave', 'heatErg', ...TALENT] },
    { key: 'nightmare', name: '召喚噩夢', skill: 59143, part: 'four', factors: ['earth', 'duration', 'nightmareEarth', 'resonance'],
      borrows: { from: ['flamer'], name: '火焰噴射', factors: ['fireRatio', 'nightmareEarth'] } },
    { key: 'carnival', name: '化學狂歡（首次爆炸）', source: '化學狂歡', short: '化學狂歡', skill: 59144, part: 'max', relicHits: 2, factors: ['fire', 'carnivalFire', 'resonance'],
      borrows: { from: ['heat'], name: '高壓火爆', factors: ['fireRatio', 'carnivalFire'] } },
    { key: 'carnivalNext', name: '化學狂歡（後續爆炸）', source: '化學狂歡', short: '化學狂歡', skill: 59144, part: 'max', factors: ['fire', 'carnivalFire', 'blasts', 'blastSync', 'resonance'],
      borrows: { from: ['heat'], name: '高壓火爆', factors: ['fireRatio', 'carnivalFire', 'blasts', 'blastSync'] } },
    { key: 'spiral', name: '地裂螺旋', skill: 59145, part: 'max', factors: ['water', 'spiralWater', 'resonance'],
      borrows: { from: ['water'], name: '水炮', factors: ['waterRatio', 'spiralWater'] } },
  ],
  factors: {
    fire: mastery('精通火鍊金術', 35016),
    water: mastery('精通水鍊金術', 35017),
    earth: mastery('精通土鍊金術', 35018),
    // Five charges, and 1.25 times with all five.
    full: { name: '5 集氣', times: 6.25 },
    charges: { name: '5 集氣', times: 5 },
    rain: { name: '造雨', source: '造雨水炮傷害', skill: 35010, var: 'var4', scale: 100, whole: true, code: 'SkillVar4:35010' },
    duration: { name: '維持時間', skill: 35008, var: 'var5', scale: 100, whole: true, code: 'SkillVar5:35008', seconds: true },
    wave: { name: '元素波動', skill: 35022, var: 'var1' },
    heatErg: { name: '聚能', erg: { set: 10, column: 'add_var1' } },
    dark: { name: '黑暗聚能', darkErg: 10 },
    resonance: { name: '屬性共鳴', skill: 59142, var: 'var3' },
    fireRatio: { name: '火屬性對平均', ratio: 'alchemyFire' },
    waterRatio: { name: '水屬性對平均', ratio: 'alchemyWater' },
    nightmareEarth: formula('土鍊金術效果', '召喚噩夢的土鍊金術效果', 59143, 'var18', 4, 'earth', 'var4'),
    carnivalFire: formula('火鍊金術效果', '化學狂歡的火鍊金術效果', 59144, 'var11', 4, 'fire', 'var2'),
    spiralWater: formula('水鍊金術效果', '地裂螺旋的水鍊金術效果', 59145, 'var11', 400, 'water', 'var1'),
    blasts: { name: '後續爆炸 4 次', skill: 59144, var: 'var6', scale: 4, whole: true },
    blastSync: { name: '秘法同步', sync: { column: 'var7', text: /化學狂歡後續爆炸傷害增加/ } },
  },
  circles: { circleWaterCannon: 'SkillVar2:35004', circleHeatBuster: 'SkillVar2:35014' },
  ranking: [{ rows: ['nightmare'], name: '召喚噩夢', skill: 59143, attack: 'alchemy', holds: ['cylinder'] }],
  sync: { kind: 'alchemy', column: 'var1' },
  differs: ['召喚噩夢消耗 4 個能量的倍率，工具是 1260%，台服是 480%', '屬性精通另加 45%，台服資料只找得到鋼瓶本身的 10%', '高壓火爆壓力 100% 另加 100%，台服說明沒有寫',
    '化學狂歡的遺物在首次爆炸計入兩次，台服說明沒有寫', '歐甘的水、火、土鍊金術效果只加一次，台服資料是加在每個結晶上'],
  conditions: '水炮、火焰噴射、高壓火爆是該屬性鍊金術傷害的倍率，三個秘法技能是四屬性平均的倍率；水炮與火焰噴射 5 集氣，火焰噴射為整段維持時間，高壓火爆壓力 100%；造雨、元素波動、屬性共鳴使用中，拿對應屬性的鋼瓶；召喚噩夢消耗 4 個能量，化學狂歡有 4 次後續爆炸；每個秘法技能都以配方放 4 個對應的結晶、對應的藥草與曼德拉草計算',
  color: '#a67c3d', emblem: 59144,
};
