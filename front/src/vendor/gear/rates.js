// Arcana skill rates, all in %. Total = (base + max(reforge, echo stone) + ogham + circle + relic + erg + own number of the weapon) x (1 + weapon / 100) x (1 + sets / 100) x each (1 + sync / 100).
import { arcanaOf } from './arcana/index.js';
import { ITEM_KEYS } from './keys.js';
import { parseMeta } from './meta.js';
import { weaponPockets, wornItems } from './sources.js';
import { echoList, metalwareList, oghamCombo, oghamList, relicList, setList } from './bonuses.js';

// parts: [variable, factor]. A string factor is another variable: the text shows only the product.
const BASE = {
  54303: { hit: ['var2', 1] },
  54307: { hit: ['var2', 1], cap: ['var8', 1], chain: ['var9', 1] },
  54306: { hit: ['var2', 'var3'] },
  54305: { hit: ['var2', 'var1'] },
  59121: { hit: ['var3', 100] }, 59122: { hit: ['var3', 100] }, 59123: { hit: ['var3', 100] },
  53001: { hit: ['var4', 1] },
  54102: { hit: ['var1', 1] }, 54103: { hit: ['var1', 1] }, 54104: { hit: ['var1', 1] },
  54101: { hit1: ['var1', 1], hit2: ['var4', 1], hit3: ['var5', 1] },
  54105: { first: ['var1', 1], rest: ['var5', 1] },
  54106: { hit: ['var5', 1] },
  59161: { hit: ['var1', 100] }, 59162: { hit: ['var1', 100] }, 59164: { hit: ['var1', 100] }, 59165: { hit: ['var5', 100] },
  21002: { hit: ['var1', 1] }, 22011: { shard: ['var2', 1] },
  59060: { hit: ['var2', 100] }, 59061: { full: ['var5', 100] }, 59062: { hit: ['var2', 100] }, 59063: { hit: ['var1', 100] }, 59064: { hit: ['var3', 100], final: ['var4', 100] },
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

/** (row definition) => { all, borrowing, missing }: the damage in % its arcana sync adds, by `boosts` of the arcana. A level counts only what its text says. */
function syncBoosts(gear, data, boosts = []) {
  const { currentClassId, classes = [] } = gear.profile.multiClass;
  const level = classes.find((c) => c.classId === currentClassId)?.arcanaLevel;
  const row = data.arcanaSync(currentClassId, level);
  return (d) => {
    const mine = boosts.filter((b) => (b.keys ? b.keys.includes(d.key) : !b.borrowed || d.borrows));
    const said = mine.filter((b) => b.text.test(row?.description ?? ''));
    const known = said.filter((b) => Number.isFinite(row[b.column]));
    const of = (list) => list.map((b) => row[b.column]).filter(Boolean);
    return { all: of(known), borrowing: of(known.filter((b) => b.borrowed)), missing: Boolean(level && mine.length && !row) || known.length < said.length };
  };
}

/** Base rates of a skill rank, or null when a number is not in the official text of that rank. */
export function baseRate(data, skillId, level) {
  const row = data.rank(skillId, level, 'base');
  if (!row || !BASE[skillId]) return null;
  const shown = new Set([...String(row.effect_description).matchAll(/(\d+(?:\.\d+)?)%/g)].map((m) => Number(m[1])));
  const out = {};
  for (const [part, [name, factor]] of Object.entries(BASE[skillId])) {
    const product = typeof factor === 'string';
    if (!shown.has(round(row[name] * (product ? row[factor] : factor)))) return null;
    out[part] = round(product ? row[name] : row[name] * factor);
  }
  return out;
}

/** { [ability code]: row name } of the arcana, to show which reforge lines raise a rate. */
export function rateNames(classId) {
  const out = {};
  for (const d of arcanaOf(classId).rates ?? []) if (d.code) out[d.code] ??= d.name.replace(/（第 1 段）$/, '');
  return out;
}

/**
 * { ogham, relic }: a rune or a relic of the lists in bonuses.js => [{ name, value }], the rates of the arcana it raises, by the rules of rateRows()
 * and with the names of rateNames().
 */
export function rateSources(classId) {
  const defs = arcanaOf(classId).rates ?? [];
  const names = rateNames(classId);
  const raised = (fits, value) => [...new Set(defs.filter(fits).map((d) => names[d.code] ?? d.name))].map((name) => ({ name, value: round(value) }));
  return {
    ogham: (o) => o.abilities.filter((a) => a.ability_code && Number.isFinite(a.value)).flatMap((a) => raised((d) => (d.oghamCode ?? d.code) === a.ability_code, a.value * oghamFactor(a))),
    relic: (r) => (Number.isFinite(r.value) ? raised((d) => ofRelic(d, r), r.value) : []),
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
  if (Number.isFinite(row?.[column])) return { value: row[column], missing: [] };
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
  if (!d.sets || !worn.length) return out;
  if (!data.itemSets.size) return [...out, '套裝資料'];
  return [...out, ...sets.filter((s) => d.sets[s.id] && (s.points === null || !Number.isFinite(s.need))).map((s) => `套裝「${s.name ?? `#${s.id}`}」的點數`)];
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
const ofRelic = (d, r) => r.skillId === d.skill && (!d.relicVar || r.variable === d.relicVar);

export function oghamTotals(gear, data) {
  const out = {};
  for (const a of oghamList(gear, data).flatMap((o) => o.abilities)) {
    if (!a.ability_code) continue;
    out[a.ability_code] = (out[a.ability_code] ?? 0) + a.value * oghamFactor(a);
  }
  return out;
}

/**
 * Rows for the current arcana, or null when it is not supported. missing: what the total lacks because the tables do not have it.
 * ranks: { [skillId]: rank } picked by the player; manual: typed circle fields; circles: from pickCircles().
 */
export function rateRows(gear, data, { weaponSet = 'I', ranks = {}, manual = {}, circles = null } = {}) {
  const { rates: defs, boosts } = arcanaOf(gear.profile?.multiClass?.currentClassId);
  if (!defs) return null;
  const boostsOf = syncBoosts(gear, data, boosts);
  const reforges = reforgeTotals(gear, data, weaponSet);
  const oghams = oghamTotals(gear, data);
  const relics = relicList(gear, data);
  const main = (gear.items ?? []).find((e) => e.pocket === weaponPockets(weaponSet)[0])?.item;
  const worn = wornItems(gear, weaponSet);
  const allSets = setList(worn.map((e) => e.item), data);
  const active = allSets.filter((s) => s.active);
  const unread = unreadLines(gear, data, weaponSet);
  const combo = oghamCombo(gear, data);
  const rows = defs.map((d) => {
    const known = ranks[d.skill] ?? gear.skillRanks?.[d.skill];
    let rank = known;
    if (rank === undefined) for (rank = TOP_RANK; rank > 0 && !data.rank(d.skill, rank, 'base'); rank--);
    const base = d.sync ? syncRate(gear, data, d.sync) : baseRate(data, d.skill, rank)?.[d.part] ?? null;
    const reforge = reforges[d.code]?.value ?? 0;
    const ogham = round(oghams[d.oghamCode ?? d.code] ?? 0);
    const circle = Number(manual[d.circle] ?? circles?.values[d.circle]) || 0;
    const circleUnread = d.circle && circles && manual[d.circle] === undefined && circles.values[d.circle] === undefined ? circles.missing : [];
    const relic = relics.filter((r) => ofRelic(d, r)).reduce((n, r) => n + (r.value ?? 0), 0);
    const ergs = [...(d.darkErg ? [d.darkErg].flat().map((set) => ergValue(main, data, { set, dark: true })) : []), ...(d.erg ? [ergValue(main, data, d.erg)] : [])];
    const erg = ergs.reduce((n, e) => n + e.value, 0);
    const weapon = weaponOwn(main?.id)[d.weapon] ?? 0;
    const own = weaponOwn(main?.id)[d.weaponAdd] ?? 0;
    // Each set is a condition of its own, and the client multiplies by them one after the other.
    const sets = round((active.reduce((n, s) => n * (1 + (d.sets?.[s.id] ?? 0) / 100), 1) - 1) * 100);
    const boost = boostsOf(d);
    const missing = [...((base === null && d.sync) || boost.missing ? ['秘法同步等級的數值'] : []), ...(base === null && BASE[d.skill] && known !== 0 ? [`技能 #${d.skill} 的數值`] : []), ...new Set([d.code, d.oghamCode].filter(Boolean).flatMap(unread)), ...circleUnread, ...ergs.flatMap((e) => e.missing), ...unreadExtras(d, { gear, data, relics, sets: allSets, worn })];
    return {
      missing, key: d.key, name: d.name, short: d.short ?? null, skill: d.skill, circleField: d.circle ?? null, leftOut: [...(d.leftOut ?? []), ...(combo?.skill_id === d.skill ? [`歐甘組合「${combo.local_name}」`] : [])], fromClient: d.fromClient ?? false, fromSync: Boolean(d.sync), ownName: d.ownName ?? '本身',
      rank, assumedRank: known === undefined, base, reforge: round(reforge), reforgeLevel: reforges[d.code]?.level ?? 0, fromEcho: reforges[d.code]?.echo ?? false, unused: reforges[d.code]?.unused ?? null,
      ogham, circle, relic, erg, own, weapon, sets, sync: boost.all, syncBorrowed: boost.borrowing, total: base === null ? null : round((base + reforge + ogham + circle + relic + erg + own) * (1 + weapon / 100) * (1 + sets / 100) * raise(boost.all)),
    };
  });
  return rows.map((r, i) => ({ ...r, ...borrow(r, defs[i].borrows, rows) }));
}

/**
 * An arcana skill also deals the damage of a talent skill: { from: row keys, name, hits: how many times it counts, how: 'add' or 'share' }.
 * Both parts are of the same attack (owner or puppet), so the rates add up; 'share' takes the rate of the row as a percentage of the other.
 * borrowed.sync: what the arcana sync adds to the borrowed part, in its total but not in each.
 * borrowed.total and combined are null while a number is unknown.
 */
function borrow(row, borrows, rows) {
  if (!borrows) return { borrowed: null, combined: null };
  const { from, how = 'add', hits = 1, unit = '發' } = borrows;
  const used = from.map((key) => rows.find((r) => r.key === key));
  const each = used.some((r) => r.total === null) ? null : round(used.reduce((n, r) => n + r.total, 0));
  const total = each === null ? null : round(each * hits * raise(row.syncBorrowed));
  return {
    borrowed: { name: borrows.name ?? used[0].name, how, hits, unit, each, sync: row.syncBorrowed, total, rows: used, missing: [...new Set(used.flatMap((r) => r.missing))] },
    combined: total === null || row.total === null ? null : round(how === 'share' ? total * row.total / 100 : total + row.total),
  };
}

/** What the total of a row is made of, as text; null without a base rate. */
export function rateFormula(r) {
  if (r.base === null) return null;
  const parts = [[r.fromSync ? '秘法同步' : '技能', r.base], [r.fromEcho ? '回音石' : '細工', r.reforge], ['歐甘', r.ogham], ['魔法陣', r.circle], ['遺物', r.relic], ['聚能', r.erg], ['武器', r.own]]
    .filter(([label, v]) => v || v === r.base).map(([label, v]) => `${label} ${v}`).join('＋');
  const times = [['武器', r.weapon], ['套裝', r.sets], ...r.sync.map((v) => ['同步', v])].filter(([, v]) => v).map(([label, v]) => `× ${label} ${round(1 + v / 100)}`).join(' ');
  return times ? `（${parts}）${times}` : parts;
}
