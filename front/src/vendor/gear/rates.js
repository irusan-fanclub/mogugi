// Arcana skill rates, all in %. Total = (base + max(reforge, echo stone) + ogham + circle + relic + erg + own number of the weapon) x (1 + weapon / 100) x (1 + sets / 100) x each (1 + sync / 100) x each factor.
import { arcanaOf } from './arcana/index.js';
import { ITEM_KEYS } from './keys.js';
import { parseMeta } from './meta.js';
import { ALCHEMY, weaponPockets, wornItems } from './sources.js';
import { weaponHand } from './weapon-hand.js';
import { raceOf } from './info.js';
import { echoList, metalwareList, oghamCombo, oghamList, relicList, setList } from './bonuses.js';

// parts: [variable, factor]. A string factor is another variable: the text shows only the product. A function gives a number the text does not show.
const BASE = {
  54303: { hit: ['var2', 1] },
  54307: { hit: ['var2', 1], cap: ['var8', 1], chain: ['var9', 1] },
  54306: { hit: ['var2', 'var3'] },
  54305: { hit: ['var2', 'var1'] },
  59121: { hit: ['var3', 100] }, 59122: { hit: ['var3', 100] }, 59123: { hit: ['var3', 100] }, 59124: { raise: ['var4', 100] },
  53001: { hit: ['var4', 1] },
  54102: { hit: ['var1', 1] }, 54103: { hit: ['var1', 1] }, 54104: { hit: ['var1', 1] },
  54101: { hit1: ['var1', 1], hit2: ['var4', 1], hit3: ['var5', 1] },
  54105: { first: ['var1', 1], rest: ['var5', 1] },
  54106: { hit: ['var5', 1] },
  59161: { hit: ['var1', 100] }, 59162: { hit: ['var1', 100] }, 59164: { hit: ['var1', 100] }, 59165: { hit: ['var5', 100] },
  21002: { hit: ['var1', 1] }, 22011: { shard: ['var2', 1] },
  59060: { hit: ['var2', 100] }, 59061: { full: ['var5', 100] }, 59062: { hit: ['var2', 100] }, 59063: { hit: ['var1', 100] }, 59064: { hit: ['var3', 100], final: ['var4', 100] },
  20017: { hit: ['var3', 1] }, 21016: { hit: ['var2', 1] }, 54304: { hit: ['var2', 1] },
  59101: { hit: ['var16', 100], next: ['var17', 100] }, 59102: { hit: ['var11', 100] }, 59103: { hit: ['var9', 100] }, 59104: { hit: ['var12', 100] }, 59105: { stab: ['var11', 100], burst: (row) => row.var16 * 100 },
  // The great explosion with the shield and the overheat full: (6 + 0.3) x 5 hits.
  59106: { stab: ['var5', 100], burst: (row) => (row.var11 + row.var10) * row.var15 * 100 },
  20019: { fifth: ['var13', 1] }, 20002: { hit: ['var1', 1] }, 22001: { hit: ['var1', 1] }, 20012: { hit: ['var4', 1] },
  59023: { most: ['var3', 100] }, 59024: { hit: ['var2', 100], infused: ['var5', 100] }, 59025: { hit: ['var7', 100], infused: ['var10', 100], tick: ['var12', 100] },
  59026: { hit: ['var2', 100], infused: ['var6', 100], frozen: ['var7', 100] }, 59028: { hit: ['var3', 100] },
  24101: { hit: ['var1', 1] }, 24102: { hit: ['var1', 1] }, 24201: { hit: ['var1', 1] }, 24202: { hit: ['var1', 1] }, 24301: { hit: ['var1', 1] }, 24302: { hit: ['var1', 1] },
  59180: { hit: ['var10', 100], last: ['var11', 100] }, 59181: { hit: ['var7', 100] }, 59182: { hit: ['var5', 100] }, 59185: { hit: ['var7', 100] }, 59186: { hit: ['var6', 100] },
  59187: { hit: ['var10', 100], last: ['var11', 100] },
  30202: { min: ['var1', 0.01], max: ['var2', 0.01] }, 30302: { min: ['var1', 0.01], max: ['var2', 0.01] }, 30102: { min: ['var1', 0.01], max: ['var2', 0.01] }, 27012: { hit: ['var1', 1] },
  30101: { min: ['var1', 0.01], max: ['var2', 0.01] }, 30201: { max: ['var2', 0.01] },
  30453: { hit: (row) => row.var1 }, // the text has only the 30% on top
  59040: { min: ['var2', 0.01], max: ['var3', 0.01] }, 59041: { min: ['var3', 0.01], max: ['var4', 0.01] }, 59042: { min: ['var2', 0.01], max: ['var3', 0.01] }, 59047: { min: ['var2', 0.01], max: ['var3', 0.01] },
  35004: { max: ['var2', 0.1] }, 35008: { max: ['var2', 0.1] }, 35014: { max: ['var2', 0.1] }, 59143: { four: ['var7', 100] }, 59144: { max: ['var15', 0.1] }, 59145: { max: ['var16', 0.1] },
};
const TOP_RANK = 18;

/** A rate the arcana sync gives instead of the rank, or null when the text of the level does not say it. */
function syncRate(gear, data, { column, text }) {
  const { currentClassId, classes = [] } = gear.profile.multiClass;
  const row = data.arcanaSync(currentClassId, classes.find((c) => c.classId === currentClassId)?.arcanaLevel);
  return text.test(row?.description ?? '') && Number.isFinite(row[column]) ? row[column] : null;
}

const round = (v) => Math.round(v * 100) / 100;
const raise = (percents) => percents.reduce((n, v) => n * (1 + v / 100), 1);

/** (row definition) => { all, borrowing, missing }: the damage in % its arcana sync adds, by `boosts` of the arcana. hand: of weaponHand(), for `holds`. A level counts only what its text says. */
function syncBoosts(gear, data, boosts = [], hand = null) {
  const { currentClassId, classes = [] } = gear.profile.multiClass;
  const level = classes.find((c) => c.classId === currentClassId)?.arcanaLevel;
  const row = data.arcanaSync(currentClassId, level);
  return (d) => {
    const mine = boosts.filter((b) => (b.keys ? b.keys.includes(d.key) : !b.borrowed || d.borrows) && (!b.holds || b.holds.includes(hand)));
    const said = mine.filter((b) => b.text.test(row?.description ?? ''));
    const known = said.filter((b) => Number.isFinite(row[b.column]));
    const of = (list) => { const all = list.map((b) => row[b.column]).filter(Boolean); return all.length && mine.some((b) => b.sum) ? [all.reduce((n, v) => n + v, 0)] : all; };
    return { all: of(known), borrowing: of(known.filter((b) => b.borrowed)), missing: Boolean(level && mine.length && !row) || known.length < said.length };
  };
}

/** Base rates of a skill rank, or null when a number is not in the official text of that rank. */
export function baseRate(data, skillId, level) {
  const row = data.rank(skillId, level, 'base');
  if (!row || !BASE[skillId]) return null;
  const shown = new Set([...String(row.effect_description).matchAll(/(\d+(?:\.\d+)?)%/g)].map((m) => Number(m[1])));
  const out = {};
  for (const [part, how] of Object.entries(BASE[skillId])) {
    if (typeof how === 'function') { const v = how(row); out[part] = Number.isFinite(v) ? round(v) : null; continue; }
    const [name, factor] = how;
    const product = typeof factor === 'string';
    if (!shown.has(round(row[name] * (product ? row[factor] : factor)))) return null;
    out[part] = round(product ? row[name] : row[name] * factor);
  }
  return out;
}

const inUnits = (f) => Boolean(f.per || f.seconds);
/** { [ability code]: row name } of the arcana, to show which reforge lines raise a rate. */
export function rateNames(classId) {
  const out = {};
  const { rates, factors = {} } = arcanaOf(classId);
  for (const d of rates ?? []) if (d.code) out[d.code] ??= d.source ?? d.name.replace(/（第 1 段）$/, '');
  for (const d of rates ?? []) Object.assign(out, d.also);
  // A line in metres or seconds cannot stand among the rates.
  for (const f of Object.values(factors)) if (f.code && !inUnits(f)) out[f.code] ??= f.source ?? f.name;
  return out;
}

/**
 * { ogham, relic }: a rune or a relic of the lists in bonuses.js => [{ name, value }], the rates of the arcana it raises, by the rules of rateRows()
 * and with the names of rateNames().
 */
export function rateSources(classId) {
  const { rates, factors = {} } = arcanaOf(classId);
  const defs = [...(rates ?? []), ...Object.values(factors).filter((f) => !inUnits(f))];
  const names = rateNames(classId);
  const raised = (fits, value) => [...new Set(defs.filter(fits).map((d) => names[d.code] ?? d.source ?? d.name))].map((name) => ({ name, value: round(value) }));
  return {
    ogham: (o) => o.abilities.filter((a) => a.ability_code && Number.isFinite(a.value)).flatMap((a) => raised((d) => (d.oghamCode ?? d.code) === a.ability_code, a.value * oghamFactor(a))),
    relic: (r) => (Number.isFinite(r.value) ? raised((d) => d.key && ofRelic(d, r), r.value * (defs.find((d) => d.key && ofRelic(d, r))?.relicScale ?? 1)) : []),
  };
}

/**
 * bullet_storm_damage, xml_shooting_rush_damage and xml_angry_rush_damage (act 2) of itemDB_Weapon.xml (all items of tw v175 looked through, not in gamedata: copy again for a new version). The client multiplies the
 * finished damage by 1 + value / 100, for the bullet storm after its rate cap (v175 0x142AA4A01, 0x142CAA71D; act 2 is checked with packets, iruneko puppet-damage.md). Only these weapons have them.
 */
const WEAPON_OWN = {
  __proto__: null,
  1270006: { bullet: 15 }, 1270036: { bullet: 15 }, 1270040: { bullet: 15 }, 1270045: { bullet: 15 },
  1270029: { bullet: 20, charge: 20 }, 1270049: { bullet: 20, charge: 20 },
  1070014: { act2: 20 }, 1070028: { act2: 20 },
  // Bows and crossbows: xml_magnum_shot_damage and xml_crash_shot_damage multiply. magnum_shot_damage and crash_fragment_damage (…Add) go into the
  // rate, for the magnum shot read in the client (iruneko ranged-aim-ratio.md) and for the fragments assumed alike.
  1040006: { magnumAdd: 50, crashAdd: 150 }, 1040104: { magnumAdd: 50, crashAdd: 150 }, 1040007: { magnumAdd: 100, crashAdd: 250 }, 1040105: { magnumAdd: 100, crashAdd: 250 },
  1040054: { magnum: 15, crash: 20 }, 1040117: { magnum: 15, crash: 20 }, 1040055: { magnum: 15, crash: 20 }, 1040118: { magnum: 15, crash: 20 },
};
/**
 * The same table, tw v175 and v176 alike, attribute by attribute: [name here, { %: item ids }].
 * lanceCharge: xml_lancecharge_damage. bash: xml_bash_damage. smash: smash_damage. smashFinal: xml_smash_final_damage. downAttack: xml_down_attack_damage.
 * dropkick: xml_dropkick_damage. pounding: pounding_damage. chainDamage: knuckle_chain_damage (the Korean tool has 80, 70, 65 and 45 instead of 50, 40, 35 and 25). thunder: xml_thunder_damage. intermediate: intermediate_magic. bolt: bolt_compose. advanced: advanced_magic_damage.
 */
const OWN_BY_NAME = [
  ['lanceCharge', { 15: [41205, 1250012, 1250014, 1250018, 1250027, 1250028, 1250040, 1250043], 20: [1250015, 1250035, 1250036, 1250037, 1250039, 1250042, 1250056],
    35: [1250005, 1250038, 1250041], 50: [1250026, 1250057] }],
  ['bash', { 5: [1020011, 1020012, 1020025], 10: [1000059, 1000091, 1010070, 1010101, 1020004, 1020024] }],
  ['smash', { 5: [1000014, 1000070, 1000073, 1010055, 1010083, 1010087], 15: [1200007, 1200058, 1200063, 1220000, 1220039, 1220043], 25: [41233, 1200086] }],
  ['smashFinal', { 20: [1200043, 1200085, 1210067, 1210085, 1220018, 1220051] }],
  ['downAttack', { 10: [1200043, 1200085, 1210067, 1210085, 1220018, 1220051] }],
  ['pounding', { 60: [41477], 80: [41481, 1260003, 1260020, 1260022, 1260024, 1260025, 1260027, 1260028, 1260030, 1260031, 1260040, 1260041] }],
  ['dropkick', { 15: [1260020, 1260041] }],
  ['chainDamage', { 25: [41477], 35: [41481, 1260024, 1260025, 1260028, 1260031, 1260040], 40: [1260003, 1260022, 1260027, 1260030], 50: [1260020, 1260041] }],
  ['bolt', { 5: [41201], 20: [1050010, 1050022, 1050023, 1050026, 1050028, 1050033, 1050051], 35: [1050002, 1050017, 1050027, 1050032, 1050052] }],
  ['intermediate', { 20: [1230031, 1230049, 1230050, 1230055, 1230057, 1230065, 1230088], 35: [1230010, 1230039, 1230056, 1230063, 1230074, 1230091] }],
  ['advanced', { 15: [1230010, 1230056, 1230063, 1230074], 30: [1230039, 1230091] }],
  ['thunder', { 10: [1230039, 1230091] }],
];
for (const [name, byValue] of OWN_BY_NAME) for (const [value, ids] of Object.entries(byValue)) for (const id of ids) WEAPON_OWN[id] = { ...WEAPON_OWN[id], [name]: Number(value) };
export const weaponOwn = (itemId) => WEAPON_OWN[itemId] ?? {};

/** damage_ratio_bonus of arrows and bolts, in %, from the same table and with the same care. */
const ARROWS = {
  10: [45040, 45104, 45105, 45111, 45112, 45113, 45114, 45115, 45116, 45167], 12: [45208, 1420009],
  15: [67220, 1420005, 1420010, 1420011, 1420016, 1420017, 1420019, 1420021, 1420022, 1420023, 1420025, 1420027, 1420031, 1420032, 1420033, 1420034, 1420035, 1420036, 1420037, 1420038, 1420039],
  20: [1420000, 1420003, 1420018, 1420020, 1420026, 1420028, 1420029], 25: [1420001, 1420006, 1420007, 1420030, 1420040, 1420041],
};
export const arrowRatio = (itemId) => Number(Object.keys(ARROWS).find((k) => ARROWS[k].includes(itemId)) ?? 0);

/**
 * One column of the erg of a weapon, when it is of that weapon set: { value, missing }.
 * value 0 without missing: no such erg, or this level does not have the effect. missing: the tables lack the number.
 */
export function ergValue(item, data, { set, dark = false, column = 'base_var1' }) {
  const meta = parseMeta(item?.metadata, ITEM_KEYS);
  const level = Number(dark ? meta.IMDEEL : meta.IMEEL);
  if (Number(meta.IMEWSI) !== set || !level) return { value: 0, missing: [] };
  const row = data.erg({ dark, type: Number(dark ? meta.IMDEET : meta.IMEET), level, weaponSet: set });
  // add_var1 is text in the tables.
  const value = typeof row?.[column] === 'string' ? parseFloat(row[column]) : row?.[column];
  if (Number.isFinite(value)) return { value, missing: [] };
  const none = row && column !== 'base_var1' && data.ergColumn(column);
  return { value: 0, missing: none ? [] : [`${dark ? '黑暗聚能' : '聚能'} ${level} 級的數值`] };
}

/** (ability code) => reforge, echo stone and ogham lines that are, or could be, about it but have no number in the tables. */
export function unreadLines(gear, data, weaponSet) {
  const unread = [];
  const lines = [...wornItems(gear, weaponSet).flatMap(({ item }) => metalwareList(item, data).map((r) => ['細工', r])), ...echoList(gear, data).flatMap((e) => e.awakening.map((r) => ['回音石', r]))];
  for (const [name, r] of lines) {
    // A line that names its effect and has no code is about something else.
    if (!Number.isFinite(r.value) && (r.id || r.code)) unread.push({ code: r.code, text: r.id ? `${name} #${r.id}` : `${name}的數值` });
  }
  for (const a of oghamList(gear, data).flatMap((o) => o.abilities)) {
    if (!Number.isFinite(a.value)) unread.push({ code: a.ability_code ?? null, text: `歐甘 #${a.ogham_ability_id}` });
  }
  return (code) => [...new Set(unread.filter((u) => !u.code || u.code === code).map((u) => u.text))];
}

/** Relics and sets a row lacks numbers for. sets: all rows of setList(). */
function unreadExtras(d, { gear, data, relics, sets, worn }) {
  const out = relics.filter((r) => r.enabled && (r.text === null || (r.skillId === d.skill && !Number.isFinite(r.value)))).map((r) => `遺物 #${r.itemId}`);
  const names = { ...d.sets, ...d.setsAdd };
  if (!Object.keys(names).length || !worn.length) return out;
  if (!data.itemSets.size) return [...out, '套裝資料'];
  return [...out, ...sets.filter((s) => names[s.id] && (s.points === null || !Number.isFinite(s.need))).map((s) => `套裝「${s.name ?? `#${s.id}`}」的點數`)];
}

/**
 * { [ability code]: { level, value, echo, unused } }: the worn reforges added up, or the echo stone when it is larger, as the game does (confirmed
 * by the player for all skills). unused: { level, value, echo } of the smaller one, which does not count, or null.
 */
export function reforgeTotals(gear, data, weaponSet) {
  const out = {};
  for (const r of wornItems(gear, weaponSet).flatMap(({ item }) => metalwareList(item, data))) {
    if (r.value === null) continue;
    out[r.code] ??= { level: 0, value: 0, echo: false, unused: null };
    out[r.code].level += r.level;
    out[r.code].value += r.value;
  }
  for (const a of echoList(gear, data).flatMap((e) => e.awakening)) {
    const { unused, ...other } = out[a.code] ?? { value: 0 };
    const stone = { level: a.level, value: a.value, echo: true };
    if (a.value > other.value) out[a.code] = { ...stone, unused: other.value > 0 ? other : null };
    else if (a.value > 0) out[a.code] = { ...other, unused: stone };
  }
  return out;
}

/** "[*100]" in the text of a rune is the factor from the stored value to the shown one. */
const oghamFactor = (a) => Number(/\[\*([\d.]+)\]/.exec(a.description)?.[1] ?? 1);
/** The rank of a skill: { rank, assumed }. Without one in the code, the highest rank of the tables. */
export function rankOf(gear, data, ranks, skill) {
  const known = ranks[skill] ?? gear.skillRanks?.[skill];
  if (known !== undefined) return { rank: known, assumed: false };
  let rank = TOP_RANK;
  while (rank > 0 && !data.rank(skill, rank, 'base')) rank--;
  return { rank, assumed: true };
}

const ofRelic = (d, r) => r.skillId === d.skill && (!d.relicVar || r.variable === d.relicVar);

export function oghamTotals(gear, data) {
  const out = {};
  for (const a of oghamList(gear, data).flatMap((o) => o.abilities)) {
    if (!a.ability_code) continue;
    out[a.ability_code] = (out[a.ability_code] ?? 0) + a.value * oghamFactor(a);
  }
  return out;
}

const setPercent = (sets, active) => round((active.reduce((n, s) => n * (1 + (sets?.[s.id] ?? 0) / 100), 1) - 1) * 100);

/**
 * (name in `factors` of the arcana) => { name, parts: [[label, %]], times, assumed, missing }, or null when it does not apply to the held weapon.
 * times is null when a number that is the factor itself is unknown.
 */
function factorReader(defs = {}, { gear, data, ranks, hand, hands, syncRow, reforges, oghams, relics, active, ofWeapon, unread, totals }) {
  const said = (b) => (!b.holds || b.holds.includes(hand)) && b.text.test(syncRow?.description ?? '');
  const read = (key) => {
    const f = defs[key];
    if (f.holds && !f.holds.includes(hand)) return null;
    if (f.ratio) return ratioOf(f, totals);
    const held = f.bothHands ? hands : hands.slice(0, 1);
    const missing = [];
    const own = (value, label) => (Number.isFinite(value) ? value : (missing.push(label), null));
    const { rank, assumed } = f.skill ? rankOf(gear, data, ranks, f.skill) : { rank: null, assumed: false };
    const row = f.skill && ((f.race && data.rank(f.skill, rank, raceOf(gear))) || data.rank(f.skill, rank, 'base'));
    const per = f.per ? row?.[f.per] : 1;
    const skill = f.skill ? own(rank === 0 && !assumed ? 0 : row?.[f.var] * (f.scale ?? 1) * per, `技能 #${f.skill} 的數值`) : 0;
    const others = (f.plus ?? []).map(read).filter(Boolean);
    missing.push(...others.flatMap((o) => o.missing));
    const raised = f.apart ? active.filter((s) => !ofWeapon.has(s.id)) : active;
    const boosts = [f.sync ?? []].flat().filter(said);
    let sync = boosts.reduce((n, b) => n + (own(syncRow[b.column], '秘法同步等級的數值') ?? 0), 0);
    const cap = boosts.find((b) => b.cap && Number.isFinite(syncRow[b.cap]));
    if (cap) sync = Math.max(0, Math.min((skill ?? 0) + sync, syncRow[cap.cap]) - (skill ?? 0));
    const ergs = held.flatMap((item) => [...(f.erg ? [ergValue(item, data, f.erg)] : []), ...[f.darkErg ?? []].flat().map((set) => ergValue(item, data, { set, dark: true }))]);
    if (f.code) missing.push(...unread(f.code));
    missing.push(...ergs.flatMap((e) => e.missing));
    const relic = f.relic ? relics.filter((r) => r.skillId === f.relic).reduce((n, r) => n + (r.value ?? 0), 0) : 0;
    const parts = [['技能', round(skill ?? 0)], ['同步', sync], [reforges[f.code]?.echo ? '回音石' : '細工', round((reforges[f.code]?.value ?? 0) * (f.seconds ? 100 : per ?? 0))], ['歐甘', round((oghams[f.code] ?? 0) * (per ?? 0))],
      ['聚能', round(ergs.reduce((n, e) => n + e.value, 0))], ['套裝', raised.reduce((n, s) => n + (f.sets?.[s.id] ?? 0), 0)], ['遺物', relic],
      ['武器', f.weapon ? round(held.reduce((n, item) => n + (weaponOwn(item.id)[f.weapon] ?? 0), 0)) : 0], ...Object.entries(f.fixed ?? {}), ...others.flatMap((o) => o.parts)];
    const grown = f.grows && read(f.grows.by);
    if (grown) {
      const at = rankOf(gear, data, ranks, f.grows.skill);
      const share = f.grows.vars.reduce((n, v) => n + (data.rank(f.grows.skill, at.rank, 'base')?.[v] ?? NaN), 0);
      missing.push(...grown.missing);
      parts.push(['增幅', round(parts.reduce((n, [, v]) => n + v, 0) * (own(share * grown.times, `技能 #${f.grows.skill} 的數值`) ?? 0))]);
    }
    const byLabel = new Map();
    for (const [label, v] of parts) if (v) byLabel.set(label, round((byLabel.get(label) ?? 0) + v));
    const sum = [...byLabel.values()].reduce((n, v) => n + v, 0);
    const times = f.times ?? Math.round((f.whole ? sum : 100 + sum) * 100) / 10000;
    return { name: f.name, parts: [...byLabel], times: (f.whole && skill === null) || others.some((o) => o.times === null) ? null : times, assumed: assumed || others.some((o) => o.assumed), missing: [...new Set(missing)] };
  };
  return read;
}
/** The alchemy damage of one element against the mean of the four, or null when the panel does not have them all. */
function ratioOf({ name, ratio }, totals) {
  const all = ALCHEMY.map((key) => totals?.[key]?.value);
  const mean = all.reduce((n, v) => n + (Number.isFinite(v) ? v : NaN), 0) / all.length;
  return mean > 0 ? { name, parts: [], times: Math.round(totals[ratio].value / mean * 10000) / 10000, assumed: false, missing: [] } : null;
}
const timesAll = (factors) => (factors.some((f) => f.times === null) ? null : factors.reduce((n, f) => n * f.times, 1));

/**
 * Rows for the current arcana, or null when it is not supported. missing: what the total lacks because the tables do not have it.
 * ranks: { [skillId]: rank } picked by the player; manual: typed circle fields; circles: from pickCircles(); totals: of sourceTable(), for `ratio`.
 */
export function rateRows(gear, data, { weaponSet = 'I', ranks = {}, manual = {}, circles = null, totals = null } = {}) {
  const { rates: defs, boosts, factors } = arcanaOf(gear.profile?.multiClass?.currentClassId);
  if (!defs) return null;
  const reforges = reforgeTotals(gear, data, weaponSet);
  const oghams = oghamTotals(gear, data);
  const relics = relicList(gear, data);
  const [main, ...offHand] = weaponPockets(weaponSet).map((pocket) => (gear.items ?? []).find((e) => e.pocket === pocket)?.item);
  const hands = [main, ...offHand].filter(Boolean);
  const hand = main ? weaponHand(main.id) : null;
  const boostsOf = syncBoosts(gear, data, boosts, hand);
  const worn = wornItems(gear, weaponSet);
  const allSets = setList(worn.map((e) => e.item), data);
  const active = allSets.filter((s) => s.active);
  const ofWeapon = new Set(setList(hands, data).filter((s) => s.active).map((s) => s.id));
  const unread = unreadLines(gear, data, weaponSet);
  const combo = oghamCombo(gear, data);
  const { currentClassId, classes = [] } = gear.profile.multiClass;
  const syncRow = data.arcanaSync(currentClassId, classes.find((c) => c.classId === currentClassId)?.arcanaLevel);
  const factorOf = factorReader(factors, { gear, data, ranks, hand, hands, syncRow, reforges, oghams, relics, active, ofWeapon, unread, totals });
  const factorsOf = (names) => (names ?? []).map(factorOf).filter((f) => f && f.times !== 1 || f?.missing.length);
  const rows = defs.map((d) => {
    const { rank, assumed: assumedRank } = rankOf(gear, data, ranks, d.skill);
    const held = d.bothHands ? hands : [main];
    const base = d.sync ? syncRate(gear, data, d.sync) : baseRate(data, d.skill, rank)?.[d.part] ?? null;
    const codes = [d.code, ...Object.keys(d.also ?? {})].filter(Boolean);
    const reforge = codes.reduce((n, code) => n + (reforges[code]?.value ?? 0), 0);
    const ogham = round(oghams[d.oghamCode ?? d.code] ?? 0);
    const circle = Number(manual[d.circle] ?? circles?.values[d.circle]) || 0;
    const circleUnread = d.circle && circles && manual[d.circle] === undefined && circles.values[d.circle] === undefined ? circles.missing : [];
    const relic = d.relicTimes ? 0 : round(relics.filter((r) => ofRelic(d, r)).reduce((n, r) => n + (r.value ?? 0), 0) * (d.relicScale ?? 1) * (d.relicHits ?? 1));
    const ergs = held.flatMap((item) => [...(d.darkErg ? [d.darkErg].flat().map((set) => ergValue(item, data, { set, dark: true })) : []), ...(d.erg ? [ergValue(item, data, d.erg)] : [])]);
    const erg = ergs.reduce((n, e) => n + e.value, 0);
    const weapon = round((raise([d.weapon ?? []].flat().map((name) => held.reduce((n, item) => n + (weaponOwn(item?.id)[name] ?? 0), 0))) - 1) * 100);
    const own = weaponOwn(main?.id)[d.weaponAdd] ?? 0;
    const fixed = Object.entries(d.fixed ?? {});
    const setAdd = active.reduce((n, s) => n + (d.setsAdd?.[s.id] ?? 0), 0);
    // Each set is a condition of its own, and the client multiplies by them one after the other.
    const sets = setPercent(d.sets, d.weaponSetsOnly ? active.filter((s) => ofWeapon.has(s.id)) : active);
    const boost = boostsOf(d);
    const times = factorsOf(d.factors);
    const all = timesAll(times);
    const missing = [...((base === null && d.sync) || boost.missing ? ['秘法同步等級的數值'] : []), ...(base === null && BASE[d.skill] && (rank !== 0 || assumedRank) ? [`技能 #${d.skill} 的數值`] : []), ...new Set([...codes, d.oghamCode].filter(Boolean).flatMap(unread)), ...circleUnread, ...ergs.flatMap((e) => e.missing), ...times.flatMap((f) => f.missing), ...unreadExtras(d, { gear, data, relics, sets: allSets, worn })];
    return {
      missing, key: d.key, name: d.name, short: d.short ?? null, skill: d.skill, circleField: d.circle ?? null, leftOut: [...(d.leftOut ?? []), ...(combo?.skill_id === d.skill ? [`歐甘組合「${combo.local_name}」`] : [])], fromClient: d.fromClient ?? false, fromSync: Boolean(d.sync), ownName: d.ownName ?? '本身',
      rank, assumedRank, brief: d.brief ?? true, factors: times, borrowedFactors: factorsOf(d.borrows?.factors), base, fixed, reforge: round(reforge), reforgeLevel: reforges[d.code]?.level ?? 0, fromEcho: reforges[d.code]?.echo ?? false, unused: reforges[d.code]?.unused ?? null,
      ogham, circle, relic, erg, own, setAdd, weapon, sets, sync: boost.all, syncBorrowed: boost.borrowing, total: base === null || all === null ? null : round((base + fixed.reduce((n, [, v]) => n + v, 0) + reforge + ogham + circle + relic + erg + own + setAdd) * (1 + weapon / 100) * (1 + sets / 100) * raise(boost.all) * all),
    };
  });
  return rows.map((r, i) => ({ ...r, ...borrow(r, defs[i].borrows, rows, data) }));
}

/**
 * An arcana skill also deals the damage of a talent skill: { from: row keys, name, hits: how many times it counts, how: 'add' or 'share' }.
 * Both parts are of the same attack (owner or puppet), so the rates add up; 'share' takes the rate of the row as a percentage of the other.
 * part: [variable of the arcana skill, factor] of the share, in %, of the talent skill that counts. factors: names of factors that raise the borrowed part too.
 * ownWeapon: false takes the talent skill without what the weapon itself multiplies it by.
 * borrowed.sync: what the arcana sync adds to the borrowed part, in its total but not in each.
 * borrowed.total and combined are null while a number is unknown.
 */
function borrow(row, borrows, rows, data) {
  if (!borrows) return { borrowed: null, combined: null };
  const { from, how = 'add', hits = 1, unit = '發', ownWeapon = true } = borrows;
  const used = from.map((key) => rows.find((r) => r.key === key));
  const each = used.some((r) => r.total === null) ? null : round(used.reduce((n, r) => n + r.total / (ownWeapon ? 1 : 1 + r.weapon / 100), 0));
  const share = borrows.part ? round(data.rank(row.skill, row.rank, 'base')?.[borrows.part[0]] * borrows.part[1]) : 100;
  const times = timesAll(row.borrowedFactors);
  const total = each === null || times === null || !Number.isFinite(share) ? null : round(each * hits * (share / 100) * raise(row.syncBorrowed) * times);
  return {
    borrowed: { name: borrows.name ?? used[0].name, how, hits, unit, each, sync: row.syncBorrowed, share, factors: row.borrowedFactors, total, rows: used, missing: [...new Set([...used.flatMap((r) => r.missing), ...row.borrowedFactors.flatMap((f) => f.missing), ...(Number.isFinite(share) ? [] : [`技能 #${row.skill} 的數值`])])] },
    combined: total === null || row.total === null ? null : round(how === 'share' ? total * row.total / 100 : total + row.total),
  };
}

/** × 主要目標 2.475（技能 200＋細工 47.5） */
export const factorText = ({ name, times, parts }) => `× ${name} ${Math.round(times * 10000) / 10000}${parts.length > 1 || parts[0]?.[0] === '技能' ? `（${parts.map(([label, v]) => `${label} ${v}`).join('＋')}）` : ''}`;

/** What the total of a row is made of, as text; null without a base rate. */
export function rateFormula(r) {
  if (r.base === null) return null;
  const parts = [[r.fromSync ? '秘法同步' : '技能', r.base], ...r.fixed, [r.fromEcho ? '回音石' : '細工', r.reforge], ['歐甘', r.ogham], ['魔法陣', r.circle], ['遺物', r.relic], ['聚能', r.erg], ['武器', r.own], ['套裝', r.setAdd]]
    .filter(([, v], i) => v || !i).map(([label, v]) => `${label} ${v}`).join('＋');
  const times = [...[['武器', r.weapon], ['套裝', r.sets], ...r.sync.map((v) => ['同步', v])].filter(([, v]) => v).map(([label, v]) => `× ${label} ${round(1 + v / 100)}`),
    ...r.factors.map(factorText)].join(' ');
  return times ? `（${parts}）${times}` : parts;
}
