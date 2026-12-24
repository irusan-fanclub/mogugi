// The metadata keys the page reads. mogugi uses this file to leave everything else out of a code, so nothing that
// could tell who someone is gets shared: a key added here must reach mogugi too, and older codes will lack it.
// parseMeta() drops unlisted keys, so a key cannot be used without being listed.

/** Rolled points of a set element are in SI_<value>; by element name. iruneko itemrecord-metadata.md. */
export const SET_ROLLS = {
  dodge_enhance: 'DGE', magnumshot_enhance: 'MSE', supportshot_enhance: 'SSE', healing_enhance: 'HE', mana_saving: 'MS', fast_attack: 'FA',
  stamina_saving: 'SS', all_alchemy_damage: 'AAD', attackdelay: 'AD', bombexpert: 'BE', pierce_regist_2: 'PR2', pierce_regist_5: 'PR5', stompdefence: 'SD',
  // Matched by their ranges: 3-5, 1-3 and 2-4 points on the gaius destruction pieces.
  continuityattack_probability: 'CAP', fleetness_duration: 'FD', weaknesspierce_duration: 'WPD',
};

/** metadata of items. MIESBG is only shown; the rest is used in calculations.
 * LP is the piercing level of the item itself, without its enchants.
 * EHLV and EHTY are the special upgrade in codes without special: { type, level } on the item (256 N, 512 S, 1024 R, from the
 * Info of the record; left out at level 0). Some items have EHLV without EHTY, so special is the one to trust.
 * WU is 14 hex digits; the last two are the magic attack of the item itself with its upgrades (iruneko itemrecord-metadata.md). The first five are blanked.
 * FL_BonusDamage0 is when the artisan bonus of a weapon ends: ms since the year 1, Taiwan time. */
export const ITEM_KEYS = new RegExp(`^(?:${[
  'MDEF', 'MPROT', 'IMRBT', 'IMRBV', 'IMROM', 'GBAMAX', 'GBAMIN', 'IMEET', 'IMEEL', 'IMEWSI', 'IMDEET', 'IMDEEL', 'MIESUI', 'LP',
  'IMSIUV\\d+', ...Object.values(SET_ROLLS).map((roll) => `SI_${roll}`),
  'EHLV', 'EHTY', 'MIESBG', 'FL_BonusDamage0', 'WU',
].join('|')})$`);

/**
 * Effect lists of an item, not metadata: { code, value } and cond when the line has one. A list is left out when empty.
 * artisanEffects: artisan upgrades, record kind 6; codes seen 1, 5, 10, 11, 14, 15, 16, 22, 113.
 * upgradeEffects: kind 3; one code may come several times and adds up. Seen 1, 3, 5, 94 to 97, 113, 179, 181, 184, 185, 224 to 226, 242, 243, 281, 282.
 * fireEffects: holy fire, kind 5; seen 10, 12, 13, 16.
 * Codes are those of PARAM in sources.js; one without a stat column is listed as not counted.
 */
export const EFFECT_LISTS = ['prefixEffects', 'suffixEffects', 'blessEffects', 'relicEffects', 'artisanEffects', 'upgradeEffects', 'fireEffects'];

/** metadata of totems. Only activated totems are in a code. IMITHE and IMITMBB, IMITMBD, IMITMBF (healing and music) have no column. */
export const TOTEM_KEYS = /^(?:MDEF|ISB(?:LIFE|MANA|STAM|STR|DEX|INT|WILL|LUCK|MAGICDMG|CRIDMG|DEFENSE)|IMITAAD|IMITBD|IMITCD|IMITAKD|IMITHE|IMITMB[BDF]|EHTOPT[1-8]|MIETBI|MIETBV)$/;

/** text of farm models: pet house slots, enhancements (EST, ETL…); ones without a stat column are only counted */
export const FARM_KEYS = /^(?:PHSLOT\d+|E[A-Z]{2})$/;

/** params of conditions, by condition id. Other conditions are only looked up by id. */
export const CONDITION_KEYS = { 1175: /^\d+$/ };

/**
 * magicCircles: { setsAt, sets: [[cell x 3] x 4] }, the magic circle sets of the client settings (mcsetlist) in the order of the game.
 * A cell is { ability, level }, the MCAID and MCELV of the circle, or null when empty; { ability: 0, level: 0 } when its item was not
 * found. Nothing else of the item goes in: no entity id, maker, designer or owner. Left out when the settings were not read, which
 * leaves the numbers to the player; four empty sets mean there is no circle. Anything but 4 x 3 of these drops the whole field.
 * setsAt: when the settings came in, at login: local time as YYYY-MM-DDThh:mm:ss, with +hh:mm or Z when known. Optional; in any other form
 * it is dropped alone.
 */

/**
 * stardust: { grade, levels, enabled, supportDamage }, each left out when it was not read; codes from before 2026-12-23 have none of it.
 * grade: 0 to 15, 0 for no stardust. levels: those of the support effects 1 to 15 in order, 0 to 10, only the ones that are open.
 * supportDamage: the % its shapes add to the support damage, 0 to 100, the largest of the shapes the character can use, whichever is
 * in use. enabled: which of the effects 1, 2 and 5 are open and switched on, [] for none; the others have no switch. mogugi makes it from
 * IMOWCTS of the stardust item, which lists the ones that are off.
 */

/**
 * extraSets: { active, sets: [{ index, items: [{ slot, item }], egoWeapons: [{ slot, type, options }] }] }, the extra equipment sets (額外裝備欄), from mogugi v0.8.1.
 * All numbers are those of the game. active: the set in use, 0 to 19, or -1 when they are off; left out when it was not read. index: 0 to 19. slot: 0 to 8 for
 * clothes, gloves, shoes, hat, robe, main hand, off hand, left and right accessory.
 * The set in use holds what it took off, not what it is made of: that is worn, in items. Without it the own gear cannot be told, so it is always in the code,
 * even without items and when the player leaves it out. Sets without items may be left out otherwise.
 * item: as in items, without the EXTRA_ITEM_UNUSED fields. egoWeapons: of the items of the set, left out when there are none.
 * These items never go into the top items list, where older pages would count them.
 */
/** Fields no calculation reads, left out of the items of the extra sets to keep a code short. */
export const EXTRA_ITEM_UNUSED = ['qty', 'durability', 'durabilityMax', 'injuryMin', 'injuryMax'];

const NUMBER = /^-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?$/;
const NUMBERS = /^[\d,]*$/;

// Type codes of the game. 8 is 64 bits wide and often an entity id, and s is any text: only pet slots, whose value is not kept, may have
// them, FL_BonusDamage0 is an 8 that must look like a time, MIESUI is an s of short numbers, and WU an s of 14 hex digits. No listed key was seen with another use of the two.
const TYPES = /^[1248fsb]$/;
const PLAIN_TYPES = /^[124fb]$/;

/** The value a code may hold for a key, or null. A pet slot only says whether it is taken. */
function allowed(key, type, value) {
  if (key.startsWith('PHSLOT')) return !TYPES.test(type) ? null : value === '' ? '' : '1';
  if (key === 'FL_BonusDamage0') return type === '8' && /^\d{14}$/.test(value) ? value : null; // an entity id has 16 digits
  if (key === 'MIESUI') return type === 's' && NUMBERS.test(value) ? value : null;
  if (key === 'WU') return type === 's' && /^[\da-f]{14}$/i.test(value) ? `00000${value.slice(5)}` : null;
  return PLAIN_TYPES.test(type) && NUMBER.test(value) ? value : null;
}

/** `KEY:type:value;…` with only the listed keys and values of the right form. */
export function trimMeta(text, keys) {
  if (typeof text !== 'string') return '';
  return text.split(';').map((token) => {
    const [key, type, ...rest] = token.split(':');
    const value = rest.length && keys.test(key) ? allowed(key, type, rest.join(':')) : null;
    return value === null ? '' : `${key}:${type}:${value};`;
  }).join('');
}
