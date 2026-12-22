// The stat columns shared by the stat panel and the source table, in display order.
export const STATS = [
  { key: 'attackMax', label: '最大傷害', unit: '' },
  { key: 'attackMin', label: '最小傷害', unit: '' },
  { key: 'magicAttack', label: '魔法攻擊力', unit: '' },
  { key: 'alchemyFire', label: '鍊金術傷害（火）', unit: '' },
  { key: 'alchemyWater', label: '鍊金術傷害（水）', unit: '' },
  { key: 'alchemyWind', label: '鍊金術傷害（風）', unit: '' },
  { key: 'alchemyEarth', label: '鍊金術傷害（土）', unit: '' },
  { key: 'critRate', label: '暴擊率', unit: '%' },
  { key: 'critDamage', label: '暴擊傷害', unit: '%' },
  { key: 'extraDamage', label: '額外傷害', unit: '%' },
  { key: 'arcanaDamage', label: '秘法技能額外傷害', unit: '%' }, // only arcana skills have it, so it is not part of extraDamage
  { key: 'balance', label: '平衡性', unit: '%' },
  { key: 'armorPierce', label: '防禦貫通', unit: '' },
  { key: 'str', label: '力量', unit: '' },
  { key: 'int', label: '智力', unit: '' },
  { key: 'dex', label: '敏捷', unit: '' },
  { key: 'will', label: '意志', unit: '' },
  { key: 'luck', label: '幸運', unit: '' },
  { key: 'life', label: '生命', unit: '' },
  { key: 'mana', label: '魔法', unit: '' },
  { key: 'stamina', label: '耐力', unit: '' },
  { key: 'defense', label: '防禦', unit: '' },
  { key: 'protection', label: '保護', unit: '' },
  { key: 'magicDefense', label: '魔防', unit: '' },
  { key: 'magicProtection', label: '魔保', unit: '' },
];

// The game window totals are not used: a stat is the sum of every source we can read.
// The base of attributes and pools is a group of the source table (base.js), so it is not added here.
// For the rest the arrays in panel.parts start with the base; what follows are server sums, kept for checking.
const ATTRIBUTES = ['str', 'int', 'dex', 'will', 'luck'];
const ATTACK = ['attackMax', 'attackMin'];
const BASE_FIRST = [...ATTACK, 'balance', ...ATTRIBUTES];
const POOLS = ['life', 'mana', 'stamina'];
const BASE_FIELD = [...POOLS, 'defense', 'protection'];

const NO_BASE = ['critRate', 'magicAttack', 'magicDefense', 'magicProtection'];
// Compared with the whole panel.parts array.
const SERVER_PARTS = [...BASE_FIRST, 'critRate', 'defense', 'protection', 'magicDefense', 'magicProtection'];

const ATTRIBUTE_CAP = 1500;
const EWECA_CAP = 300;
const BALANCE_CAP = 80;

// What attribute totals give, checked with two characters: iruneko analysis 20261222_character-window-formulas.md.
export const CONVERSIONS = [
  { stat: 'defense', from: 'str', per: 10 }, { stat: 'magicDefense', from: 'will', per: 10 },
  { stat: 'magicProtection', from: 'int', per: 20 }, { stat: 'magicAttack', from: 'int', per: 5 },
  { stat: 'armorPierce', from: 'dex', per: 15 },
];

/** Critical rate from luck and will, fractions kept: with the other sources it is the window of three characters. null = unknown. */
export function critFrom(totals) {
  const { luck, will } = totals;
  return luck.value === null || will.value === null ? null : Math.max(0, luck.value - 10) / 5 + Math.max(0, will.value - 10) / 10;
}

/** The window drops the fraction of everything but the percentages of damage; the critical rate has one decimal. */
export function displayed(key, value) {
  if (key === 'critRate') return Math.ceil(value * 10 - 0.5 - 1e-6) / 10; // 459.35 is shown as 459.3, 479.775 as 479.8
  const { unit } = STATS.find((s) => s.key === key);
  return unit === '%' && key !== 'balance' ? value : Math.trunc(value + Math.sign(value) * 1e-6);
}

const num = (v) => (Number.isFinite(v) ? v : null);
const sum = (list) => list.reduce((a, b) => a + b, 0);

/**
 * The game's formula (iruneko character-parameter.md): eweca may pass the limit by 300,
 * condition (echo stone innate values) is added after every cap.
 * parts: [base, mod, food, toxic, eweca, condition].
 */
export function attributeTotal([base, mod, food, toxic, eweca, condition], limit) {
  const main = Math.min(Math.min(base, limit) + mod + food, limit);
  return Math.max(0, Math.min(main + toxic + eweca, limit + EWECA_CAP) + condition);
}

/** { [stat]: value } the attribute totals give; a stat is left out when its attribute is unknown. */
export function converted(totals) {
  return Object.fromEntries(CONVERSIONS.filter(({ from }) => totals[from].value !== null)
    .map(({ stat, from, per }) => [stat, Math.max(0, Math.floor((totals[from].value - 10) / per))]));
}

/** Attribute and pool totals of the server, as the window has them; null where the code cannot tell. */
export function serverTotals(gear) {
  const { parts, limits, ...panel } = gear.panel ?? {};
  const out = {};
  for (const key of ATTRIBUTES) {
    const ok = Array.isArray(parts?.[key]) && parts[key].length === 6 && parts[key].every(Number.isFinite) && Number.isFinite(limits?.[key]);
    out[key] = ok ? attributeTotal(parts[key], ATTRIBUTE_CAP + limits[key]) : null;
  }
  for (const key of ['life', 'mana', 'stamina']) out[key] = panel.level > 0 ? num(panel[`${key}Max`]) : null;
  return out;
}

function baseOf(parts, key) {
  const base = BASE_FIRST.includes(key) ? num(parts?.[key]?.[0]) : BASE_FIELD.includes(key) ? num(parts?.base?.[key]) : null;
  // Only whether it is there counts: without the server's block the code has no eweca either.
  return base !== null && [...ATTRIBUTES, ...POOLS].includes(key) ? 0 : base;
}

/**
 * Eweca is read from the code here, not passed in sources: the cap treats it differently.
 * sources: { [stat]: sum over all sources } except `condition`, which holds echo stone innate values.
 * Per stat `{ value, base }`, or `{ value, sourcesOnly }` where the game sends no base; value null = unknown. base is 0 for attributes and pools.
 * capUnknown marks an uncapped value that may be over a cap the code does not tell.
 */
export function statTotals(gear, sources = {}, { condition = {} } = {}) {
  const { parts, limits } = gear.panel ?? {};
  const fromEweca = ewecaPart(gear);
  const out = {};
  for (const { key } of STATS) {
    if (!BASE_FIRST.includes(key) && !BASE_FIELD.includes(key)) {
      out[key] = { value: sources[key] ?? null, sourcesOnly: true };
      continue;
    }
    const base = baseOf(parts, key);
    const added = sources[key] ?? 0;
    const late = condition[key] ?? 0;
    const eweca = fromEweca[key] ?? 0;
    out[key] = { value: base === null ? null : base + added + eweca + late, base };
    const isAttribute = ATTRIBUTES.includes(key);
    if (base === null || !(isAttribute || key === 'balance')) continue;
    const extra = num(limits?.[key]);
    const capped = (raise) => (isAttribute
      ? attributeTotal([base, added, 0, 0, eweca, late], ATTRIBUTE_CAP + raise)
      : Math.min(base + added, BALANCE_CAP + raise));
    if (extra !== null) out[key].value = capped(extra);
    else if (capped(0) < out[key].value) out[key].capUnknown = true;
  }
  return out;
}

function serverSum(panel, key) {
  const { parts } = panel;
  // With two weapons the server leaves the weapon part of these at 0; stat 115 of the critical rate has no sample.
  if ((ATTACK.includes(key) || key === 'critRate') && panel.dualWield) return null;
  // The fourth attack part is the melee value again; masteryAttack counts it for the weapons that use it.
  if (ATTACK.includes(key)) return Array.isArray(parts?.[key]) && parts[key].slice(0, 3).every(Number.isFinite) ? sum(parts[key].slice(0, 3)) : null;
  if (SERVER_PARTS.includes(key)) {
    return Array.isArray(parts?.[key]) && parts[key].every(Number.isFinite) ? sum(parts[key]) : null;
  }
  if (key === 'magicAttack') return num(panel.magicAttackMod);
  // lifeMax is already base + mod.
  if (['life', 'mana', 'stamina'].includes(key)) return panel.level > 0 ? num(panel[`${key}Max`]) : null;
  return null;
}

const RACES = { 8: 'giant', 9: 'elf', 10: 'human' };

/** panel.charType: 8000-8002 giant, 9000-9002 elf, 10000-10002 human; anything else is unknown. */
export function raceOf(gear) {
  const type = gear.panel?.charType;
  return type % 1000 <= 2 ? RACES[Math.floor(type / 1000)] ?? null : null;
}

// The code has the attributes of Shine of Eweca but not its life, mana and stamina. At rank 1 it gives 447 strength
// and these; other ranks keep the ratio within 1 (tables: wikiwiki.jp, highest race of each stat).
const EWECA_POOLS = { life: 352 / 447, mana: 352 / 447, stamina: 283 / 447 };

/** The server's eweca bonus. No client table explains it, so it is a source of its own. null = not read. */
export function ewecaPart(gear) {
  const out = Object.fromEntries(ATTRIBUTES.map((key) => [key, num(gear.panel?.parts?.[key]?.[4])]));
  for (const [key, ratio] of Object.entries(EWECA_POOLS)) out[key] = out.str === null ? null : Math.round(out.str * ratio);
  return out;
}

/** Server sum minus base, eweca and sources, all before caps: what no source explains. For comparison only. */
export function unclassified(gear, sources = {}, { condition = {} } = {}) {
  const panel = gear.panel ?? {};
  const eweca = ewecaPart(gear);
  return Object.fromEntries(STATS.map(({ key }) => {
    const server = serverSum(panel, key);
    const base = NO_BASE.includes(key) ? 0 : baseOf(panel.parts, key);
    if (server === null || base === null) return [key, null];
    return [key, Math.round((server - base - (eweca[key] ?? 0) - (sources[key] ?? 0) - (condition[key] ?? 0)) * 100) / 100];
  }));
}
