import { enchantCondition } from './conditions.js';
import { ITEM_KEYS, TOTEM_KEYS } from './keys.js';
import { parseMeta } from './meta.js';

export const ALCHEMY = ['alchemyFire', 'alchemyWater', 'alchemyWind', 'alchemyEarth'];

/**
 * Main hand, then off hand pockets of a weapon set. Set I keeps shields in 12 and scores or puppets in 14:
 * inferred from the server sums of three characters, not tested by swapping gear.
 */
export function weaponPockets(set) {
  return set === 'II' ? [11, 13] : [10, 12, 14];
}
const WEAPON_POCKETS = [...weaponPockets('I'), ...weaponPockets('II')];
const LOOKS_ONLY = [43, 44, 45, 46, 47, 48, 90, 91, 92]; // costume pockets

/** Items that count: everything worn except costumes and the other weapon set. */
export function wornItems(gear, set) {
  const other = weaponPockets(set === 'II' ? 'I' : 'II');
  return (Array.isArray(gear.items) ? gear.items : []).filter((e) => e?.item && !LOOKS_ONLY.includes(e.pocket) && !other.includes(e.pocket));
}

// Enchant param codes, iruneko itemrecord/paramcode.csv. Per-weapon damage (dual gun, marionette…) has no column.
export const PARAM = {
  1: ['life'], 3: ['mana'], 5: ['stamina'], 10: ['str'], 11: ['dex'], 12: ['int'], 13: ['will'], 14: ['luck'],
  15: ['attackMin'], 16: ['attackMax'], 19: ['critRate'], 20: ['protection'], 21: ['defense'], 22: ['balance'],
  52: ['magicDefense'], 53: ['magicAttack'], 54: ['magicProtection'],
  94: ['alchemyFire'], 95: ['alchemyEarth'], 96: ['alchemyWind'], 97: ['alchemyWater'], 241: ALCHEMY, 265: ['critDamage'], 288: ['arcanaDamage'],
};
/** % of arcana damage an item has by itself, by item id: ar_damage_rate_bonus in the client's ItemDB_SubEquip.xml, tw v175, where only these two have it. Not in gamedata. */
const OWN_ARCANA_DAMAGE = { 3160099: 3, 3160151: 3 };
const NO_VALUE_CODE = 153; // a flag line, not a stat

const list = (v) => (Array.isArray(v) ? v : []);
const effectsOf = (stats, value) => stats.map((stat) => ({ stat, value }));

export function sumEffects(effects) {
  const out = {};
  for (const { stat, value } of effects) out[stat] = (out[stat] ?? 0) + value;
  return out;
}

/**
 * Effect lines of an item with their conditions judged. name: a key for the open conditions; option: the optionset, for the text.
 * inactive = conditions the character does not meet; unmapped = no column, or ranks unread; open = see itemEffects().
 */
export function readLines(lines, { name = '', option, gear = {}, unmet = new Set() } = {}) {
  const out = { effects: [], unmapped: [], inactive: [], open: [] };
  list(lines).forEach((line, i) => {
    if (line.code === NO_VALUE_CODE) return;
    const stats = PARAM[line.code];
    if (!stats) { out.unmapped.push(line); return; }
    const effects = effectsOf(stats, line.value);
    const { met, skill, text } = enchantCondition(line, stats[0], option, gear);
    if (met === null) {
      const key = `${name}:${i}`;
      out.open.push({ key, text, met: !unmet.has(key) });
      if (!unmet.has(key)) out.effects.push(...effects);
    } else if (met === 'unread') out.unmapped.push(line);
    else if (met) out.effects.push(...effects);
    else out.inactive.push({ code: line.code, value: line.value, skill, text });
  });
  return out;
}

/**
 * Magic attack of the item itself, out of its metadata. Upgrades that raise it write it here and nowhere else: no effect of ItemUpgradeDB.xml (tw v171)
 * has both this and an option set, so upgradeEffects never repeats it. null: 128 and up may be a negative number; none was seen.
 */
export function ownMagicAttack(metadata) {
  const value = /^[\da-f]{12}([\da-f]{2})$/i.exec(parseMeta(metadata, ITEM_KEYS).WU ?? '')?.[1];
  if (!value) return 0;
  const n = parseInt(value, 16);
  return n < 128 ? n : null;
}

/**
 * Effects of the item itself and its enchants. optionsets: by id.
 * unmet: keys of the open conditions the player switched off.
 * inactive = conditions the character does not meet: [{ code, value, skill, text }]; unmapped = no column, or ranks unread;
 * open = conditions the code cannot tell, taken as met unless switched off: [{ key, text, met }].
 */
export function itemEffects({ pocket, item }, gear, { optionsets = {}, unmet = new Set() } = {}) {
  const base = [];
  const add = (stat, value) => { if (Number.isFinite(value) && value) base.push({ stat, value }); };
  if (WEAPON_POCKETS.includes(pocket)) {
    for (const stat of ['attackMin', 'attackMax', 'balance']) add(stat, item[stat]);
    add('critRate', item.critical);
  }
  add('defense', item.defense);
  add('protection', item.protection);
  const meta = parseMeta(item.metadata, ITEM_KEYS);
  add('magicDefense', Number(meta.MDEF));
  add('magicProtection', Number(meta.MPROT));
  add('arcanaDamage', OWN_ARCANA_DAMAGE[item.id]);
  const magicAttack = ownMagicAttack(item.metadata);
  add('magicAttack', magicAttack);

  const [p, s] = [['p', item.prefixEffects, item.enchantPrefix], ['s', item.suffixEffects, item.enchantSuffix]]
    .map(([side, lines, id]) => readLines(lines, { name: `${pocket}:${side}`, option: optionsets[id], gear, unmet }));
  const both = (key) => [...p[key], ...s[key]];
  return { base, enchant: both('effects'), open: both('open'), inactive: both('inactive'), unmapped: [...both('unmapped'), ...(magicAttack === null ? [{ code: 53 }] : [])] };
}

// iruneko itemrecord-totem.md; EHTOPT1-8 are the fixed slots of enhanceable charms.
export const TOTEM_META = {
  MDEF: ['magicDefense'], ISBLIFE: ['life'], ISBMANA: ['mana'], ISBSTAM: ['stamina'],
  ISBSTR: ['str'], ISBDEX: ['dex'], ISBINT: ['int'], ISBWILL: ['will'], ISBLUCK: ['luck'],
  ISBMAGICDMG: ['magicAttack'], IMITAAD: ALCHEMY, IMITBD: ['extraDamage'], IMITCD: ['critDamage'], IMITAKD: ['arcanaDamage'],
  EHTOPT1: ['int'], EHTOPT2: ['str'], EHTOPT3: ['luck'], EHTOPT4: ['dex'],
  EHTOPT5: ['will'], EHTOPT6: ['life'], EHTOPT7: ['stamina'], EHTOPT8: ['mana'],
};
// Extra charm option: id MIETBI, value MIETBV.
const CHARM_BONUS = {
  __proto__: null,
  10: 'defense', 11: 'attackMax', 12: 'attackMin', 13: 'magicAttack', 14: 'magicDefense',
  15: 'alchemyWater', 16: 'alchemyFire', 17: 'alchemyWind', 18: 'alchemyEarth', 59: 'extraDamage',
};

const TOTEM_NATIVE = { attackMin: 'attackMin', attackMax: 'attackMax', defense: 'defense', critical: 'critRate' };
const NO_COLUMN = ['IMITHE', 'IMITMBD', 'IMITMBF'];

// The three coins of Bri Leith that raise the damage of arcana skills. Codes made before IMITAKD was listed lack it.
const COINS = [5160409, 5160410, 5160411];
export const lacksArcanaDamage = (gear) => list(gear.totems)
  .some((e) => COINS.includes(e?.item?.id) && parseMeta(e.item.metadata, TOTEM_KEYS).IMITAKD === undefined);

/** Sum of one extra option (MIETBI, 10 + its place in random_enhance_bonus_option) over the charms. */
export function charmOption(gear, id) {
  return list(gear.totems).map((e) => parseMeta(e?.item?.metadata, TOTEM_KEYS))
    .reduce((n, meta) => n + (Number(meta.MIETBI) === id ? Number(meta.MIETBV) || 0 : 0), 0);
}

/** Activated totems that give stats; the code also lists effect cards, which are left out. */
export function totemList(gear, names) {
  const rows = [];
  for (const entry of list(gear.totems)) {
    const item = entry?.item;
    if (!item) continue;
    const effects = [];
    const unmapped = [];
    const meta = parseMeta(item.metadata, TOTEM_KEYS);
    for (const [field, stat] of Object.entries(TOTEM_NATIVE)) if (item[field]) effects.push({ stat, value: item[field] });
    // A badge may write one number in both places, as it does with the maximum damage.
    if (!item.defense && Number(meta.ISBDEFENSE)) effects.push({ stat: 'defense', value: Number(meta.ISBDEFENSE) });
    for (const key of NO_COLUMN) if (Number(meta[key])) unmapped.push(`${key} ${meta[key]}`);
    for (const [key, stats] of Object.entries(TOTEM_META)) {
      if (Number(meta[key])) effects.push(...effectsOf(stats, Number(meta[key])));
    }
    if (Number(meta.ISBCRIDMG)) effects.push({ stat: 'critDamage', value: Math.round(Number(meta.ISBCRIDMG) * 1000) / 10 }); // a share, 0.05 is 5%
    if (Number(meta.MIETBV)) {
      const stat = CHARM_BONUS[meta.MIETBI];
      if (stat) effects.push({ stat, value: Number(meta.MIETBV) });
      else unmapped.push(`MIETBI ${meta.MIETBI}:${meta.MIETBV}`);
    }
    if (effects.length || unmapped.length) rows.push({ itemId: item.id, name: names[item.id] ?? null, effects, unmapped });
  }
  return rows;
}
