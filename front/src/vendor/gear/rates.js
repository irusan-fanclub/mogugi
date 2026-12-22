// Arcana skill rates, all in %. Total = (base + max(reforge, echo stone) + ogham + circle + relic + erg) x (1 + weapon / 100) x (1 + sets / 100).
import { arcanaOf } from './arcana/index.js';
import { ITEM_KEYS } from './keys.js';
import { parseMeta } from './meta.js';
import { weaponPockets, wornItems } from './sources.js';
import { echoList, metalwareList, oghamList, relicList, setList } from './bonuses.js';

// parts: [variable, factor]. A string factor is another variable: the text shows only the product.
const BASE = {
  54303: { hit: ['var2', 1] },
  54307: { hit: ['var2', 1], cap: ['var8', 1], chain: ['var9', 1] },
  54306: { hit: ['var2', 'var3'] },
  54305: { hit: ['var2', 'var1'] },
  59121: { hit: ['var3', 100] }, 59122: { hit: ['var3', 100] }, 59123: { hit: ['var3', 100] },
  54102: { hit: ['var1', 1] }, 54103: { hit: ['var1', 1] }, 54104: { hit: ['var1', 1] },
  54101: { hit1: ['var1', 1], hit2: ['var4', 1], hit3: ['var5', 1] },
  54105: { first: ['var1', 1], rest: ['var5', 1] },
  54106: { hit: ['var5', 1] },
  59161: { hit: ['var1', 100] }, 59162: { hit: ['var1', 100] }, 59164: { hit: ['var1', 100] }, 59165: { hit: ['var5', 100] },
};
const TOP_RANK = 18;

const round = (v) => Math.round(v * 100) / 100;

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
 * bullet_storm_damage, xml_shooting_rush_damage and xml_angry_rush_damage (act 2) of itemDB_Weapon.xml (tw171, not in gamedata). The client multiplies the
 * finished damage by 1 + value / 100, for the bullet storm after its rate cap (v175 0x142AA4A01, 0x142CAA71D; act 2 is checked with packets, iruneko puppet-damage.md). Only these weapons have them.
 */
const WEAPON_OWN = {
  __proto__: null,
  1270006: { bullet: 15 }, 1270036: { bullet: 15 }, 1270040: { bullet: 15 }, 1270045: { bullet: 15 },
  1270029: { bullet: 20, charge: 20 }, 1270049: { bullet: 20, charge: 20 },
  1070014: { act2: 20 }, 1070028: { act2: 20 },
};
export const weaponOwn = (itemId) => WEAPON_OWN[itemId] ?? {};

/** Erg of the main weapon: the dark one raises a skill, the normal one does so only in its extra columns. */
function ergRate(item, { darkErg, erg }, data) {
  const meta = parseMeta(item?.metadata, ITEM_KEYS);
  const set = Number(meta.IMEWSI);
  if (darkErg === set) return data.erg({ dark: true, type: Number(meta.IMDEET), level: Number(meta.IMDEEL), weaponSet: set })?.base_var1 ?? 0;
  if (erg?.set === set) return Number(data.erg({ dark: false, type: Number(meta.IMEET), level: Number(meta.IMEEL), weaponSet: set })?.[erg.column]) || 0;
  return 0;
}

/** { [ability code]: { level, value, echo } }: the worn reforges added up, or the echo stone when it is larger. */
export function reforgeTotals(gear, data, weaponSet) {
  const out = {};
  for (const r of wornItems(gear, weaponSet).flatMap(({ item }) => metalwareList(item, data))) {
    if (r.value === null) continue;
    out[r.code] ??= { level: 0, value: 0, echo: false };
    out[r.code].level += r.level;
    out[r.code].value += r.value;
  }
  for (const a of echoList(gear, data).flatMap((e) => e.awakening)) {
    if (a.value > (out[a.code]?.value ?? 0)) out[a.code] = { level: a.level, value: a.value, echo: true };
  }
  return out;
}

function oghamTotals(gear, data) {
  const out = {};
  for (const a of oghamList(gear, data).flatMap((o) => o.abilities)) {
    if (!a.ability_code) continue;
    const factor = Number(/\[\*([\d.]+)\]/.exec(a.description)?.[1] ?? 1);
    out[a.ability_code] = (out[a.ability_code] ?? 0) + a.value * factor;
  }
  return out;
}

/**
 * Rows for the current arcana, or null when it is not supported.
 * ranks: { [skillId]: rank } picked by the player; manual: the circle fields.
 */
export function rateRows(gear, data, { weaponSet = 'I', ranks = {}, manual = {} } = {}) {
  const defs = arcanaOf(gear.profile?.multiClass?.currentClassId).rates;
  if (!defs) return null;
  const reforges = reforgeTotals(gear, data, weaponSet);
  const oghams = oghamTotals(gear, data);
  const relics = relicList(gear, data);
  const main = (gear.items ?? []).find((e) => e.pocket === weaponPockets(weaponSet)[0])?.item;
  const active = setList(wornItems(gear, weaponSet).map((e) => e.item), data).filter((s) => s.active);
  return defs.map((d) => {
    const known = ranks[d.skill] ?? gear.skillRanks?.[d.skill];
    let rank = known;
    if (rank === undefined) for (rank = TOP_RANK; rank > 0 && !data.rank(d.skill, rank, 'base'); rank--);
    const base = baseRate(data, d.skill, rank)?.[d.part] ?? null;
    const reforge = reforges[d.code]?.value ?? 0;
    const ogham = round(oghams[d.code] ?? 0);
    const circle = Number(manual[d.circle]) || 0;
    const relic = relics.filter((r) => r.skillId === d.skill).reduce((n, r) => n + (r.value ?? 0), 0);
    const erg = ergRate(main, d, data);
    const weapon = weaponOwn(main?.id)[d.weapon] ?? 0;
    // Each set is a condition of its own, and the client multiplies by them one after the other.
    const sets = round((active.reduce((n, s) => n * (1 + (d.sets?.[s.id] ?? 0) / 100), 1) - 1) * 100);
    return {
      key: d.key, name: d.name, skill: d.skill, circleField: d.circle ?? null, note: d.note ?? null, pending: d.pending ?? null, fromClient: d.fromClient ?? false,
      rank, assumedRank: known === undefined, base, reforge: round(reforge), reforgeLevel: reforges[d.code]?.level ?? 0, fromEcho: reforges[d.code]?.echo ?? false,
      ogham, circle, relic, erg, weapon, sets, total: base === null ? null : round((base + reforge + ogham + circle + relic + erg) * (1 + weapon / 100) * (1 + sets / 100)),
    };
  });
}

/** What the total of a row is made of, as text; null without a base rate. */
export function rateFormula(r) {
  if (r.base === null) return null;
  const parts = [['技能', r.base], [r.fromEcho ? '回音石' : '細工', r.reforge], ['歐甘', r.ogham], ['魔法陣', r.circle], ['遺物', r.relic], ['聚能', r.erg]]
    .filter(([label, v]) => v || label === '技能').map(([label, v]) => `${label} ${v}`).join('＋');
  const times = [['武器', r.weapon], ['套裝', r.sets]].filter(([, v]) => v).map(([label, v]) => `× ${label} ${round(1 + v / 100)}`).join(' ');
  return times ? `（${parts}）${times}` : parts;
}
