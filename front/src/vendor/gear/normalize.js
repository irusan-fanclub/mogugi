// A code is text pasted from anyone. Everything after this step may trust the types: ids, levels and values are
// finite numbers, lists hold only objects of the expected shape. A field of the wrong type is dropped, which
// the page shows as "not read".
import { EFFECT_LISTS } from './keys.js';
import { isPacked, unpackRanks } from './ranks.js';
import { SWITCHED } from './stardust.js';

const MAX_RANK = 100; // skills end at 18; loops run up to the rank

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumber = Number.isFinite;

/** Only the numbers and booleans directly in an object. */
const scalars = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => isNumber(v) || typeof v === 'boolean'));

/** Sets out[key] to what make() accepts, or removes it: scalars() may have copied a number that belongs to a list. */
function take(out, from, key, make) {
  const v = make(from[key]);
  if (v !== undefined && v !== null) out[key] = v; else delete out[key];
}
const text = (v) => (typeof v === 'string' ? v : undefined);
const object = (make) => (v) => (isObject(v) ? make(v) : undefined);
const listOf = (make) => (v) => (Array.isArray(v) ? v.map(make).filter((x) => x !== undefined) : undefined);
const numbers = listOf((v) => (isNumber(v) ? v : undefined));
/** Positions matter here, so an unread number stays as null. */
const positions = (v) => (Array.isArray(v) ? v.map((n) => (isNumber(n) ? n : null)) : undefined);
/** Rows of plain numbers that must have all of `needed`. */
const rows = (...needed) => listOf((v) => (isObject(v) && needed.every((k) => isNumber(v[k])) ? scalars(v) : undefined));

const panel = object((v) => {
  const out = scalars(v);
  take(out, v, 'limits', object(scalars));
  take(out, v, 'parts', object((parts) => {
    const p = {};
    for (const key of Object.keys(parts)) take(p, parts, key, (x) => (Array.isArray(x) ? positions(x) : undefined));
    take(p, parts, 'base', object(scalars));
    take(p, parts, 'weaponAttack', object((w) => {
      const kinds = {};
      for (const key of Object.keys(w)) take(kinds, w, key, positions);
      return kinds;
    }));
    return p;
  }));
  return out;
});

const count = (v) => Number.isInteger(v) && v >= 0;
const whole = (most) => (n) => (Number.isInteger(n) && n >= 0 && n <= most ? n : undefined);

/** trainingTalent: a talent id, and 0 is one; age, rebirths and maxLevel are stats 46, 43 and 42. Older codes lack the four. */
const profile = object((v) => {
  const out = {};
  take(out, v, 'supportRace', (n) => (isNumber(n) ? n : undefined));
  take(out, v, 'trainingTalent', whole(255));
  for (const key of ['age', 'rebirths', 'maxLevel']) take(out, v, key, whole(65535));
  take(out, v, 'titles', object(scalars));
  take(out, v, 'talent', object((t) => {
    const talent = scalars(t);
    take(talent, t, 'ownedTitleIds', numbers);
    return talent;
  }));
  take(out, v, 'multiClass', object((m) => {
    const multi = scalars(m);
    take(multi, m, 'classes', rows('classId'));
    return multi;
  }));
  return out;
});

/** Effect lines; cond is kept only whole. */
const effects = listOf((v) => {
  if (!isObject(v) || !isNumber(v.code) || !isNumber(v.value)) return undefined;
  const out = scalars(v);
  take(out, v, 'cond', object(({ func, a, b }) => ([func, a, b].every(isNumber) ? { func, a, b } : undefined)));
  return out;
});

const item = (v) => {
  const out = scalars(v);
  for (const key of EFFECT_LISTS) take(out, v, key, effects);
  take(out, v, 'metalware', rows('id', 'level'));
  take(out, v, 'awakening', rows('code', 'level'));
  take(out, v, 'metadata', text);
  take(out, v, 'special', object(({ type, level }) => (isNumber(type) && isNumber(level) ? { type, level } : undefined)));
  return out;
};
const entries = listOf((v) => (isObject(v) && isNumber(v.pocket) && isObject(v.item) && isNumber(v.item.id) ? { ...scalars(v), item: item(v.item) } : undefined));

const ranks = object((v) => (isPacked(v) ? unpackRanks(v) : Object.fromEntries(Object.entries(v)
  .filter(([id, rank]) => /^\d+$/.test(id) && Number.isInteger(rank) && rank >= 0 && rank <= MAX_RANK))));

const farm = listOf((v) => (isObject(v) && isNumber(v.facility) ? { ...scalars(v), text: text(v.text) ?? '' } : undefined));
const conditions = listOf((v) => (isObject(v) && isNumber(v.id) ? { ...scalars(v), params: text(v.params) ?? '' } : undefined));
const blessing = (v) => (Number.isInteger(v) && v >= 0 && v <= 4 ? v : undefined);
const ogham = listOf((v) => (isObject(v) && isNumber(v.kind) && isNumber(v.level) && isNumber(v.slot) ? { ...scalars(v), options: numbers(v.options) ?? [] } : undefined));
const egos = listOf((v) => (isObject(v) && isNumber(v.pocket) && isNumber(v.type) ? { ...scalars(v), options: text(v.options) ?? '' } : undefined));

/** A pair of titles, which the game sets together; 0 is none. */
const titlePair = object((v) => ([v.titleId, v.optionTitleId].every(count) ? { titleId: v.titleId, optionTitleId: v.optionTitleId } : undefined));
const setTitles = (v) => (isObject(v) && !Object.keys(v).length ? {} : titlePair(v));
/** One wrong stone drops the list: left out alone, it would read as an empty slot, and with a tick that means taken off. */
const echoStones = (v) => {
  if (!Array.isArray(v) || !v.every((c) => isObject(c) && whole(2)(c.slot) !== undefined && isObject(c.item) && isNumber(c.item.id))) return undefined;
  return new Set(v.map((c) => c.slot)).size === v.length ? v.map((c) => ({ slot: c.slot, item: item(c.item) })) : undefined;
};

/** Extra equipment sets; the format is in keys.js. A wrong number of the game is never corrected: which set or slot was meant cannot be told. */
const extraSet = (v) => {
  if (!isObject(v) || whole(19)(v.index) === undefined || !Array.isArray(v.items)) return undefined;
  const cells = v.items.filter((c) => isObject(c) && whole(8)(c.slot) !== undefined);
  const once = (list, slot) => list.filter((c) => c.slot === slot).length === 1;
  const items = cells.filter((c) => once(cells, c.slot) && isObject(c.item) && isNumber(c.item.id)).map((c) => ({ slot: c.slot, item: item(c.item) }));
  const readable = (slot) => items.some((c) => c.slot === slot);
  const unread = [...new Set(cells.map((c) => c.slot))].filter((slot) => !readable(slot)).sort((a, b) => a - b);
  const out = { index: v.index, items };
  take(out, v, 'swap', whole(511));
  take(out, v, 'titles', setTitles);
  take(out, v, 'echoSwap', whole(7));
  take(out, v, 'echoStones', echoStones);
  take(out, v, 'egoWeapons', listOf((e) => (isObject(e) && readable(e.slot) && isNumber(e.type) ? { slot: e.slot, type: e.type, options: text(e.options) ?? '' } : undefined)));
  if (out.egoWeapons) out.egoWeapons = out.egoWeapons.filter((e) => once(out.egoWeapons, e.slot));
  return unread.length ? { ...out, unread } : out;
};
const extraSets = object((v) => {
  if (!Array.isArray(v.sets)) return undefined;
  const times = (index) => v.sets.filter((s) => s?.index === index).length;
  const out = { sets: v.sets.map(extraSet).filter((s) => s && times(s.index) === 1) };
  take(out, v, 'active', (n) => (n === -1 ? n : whole(19)(n)));
  take(out, v, 'ownTitles', titlePair);
  return out;
});

/** 4 sets of 3 cells, by position. One wrong cell drops the field, so the player fills the numbers in. */
const ISO_TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:Z|[+-]\d\d:\d\d)?$/;
const circles = object(({ sets, setsAt }) => {
  const cell = (c) => c === null || (isObject(c) && count(c.ability) && count(c.level));
  if (!Array.isArray(sets) || sets.length !== 4 || !sets.every((s) => Array.isArray(s) && s.length === 3 && s.every(cell))) return undefined;
  const at = typeof setsAt === 'string' && ISO_TIME.test(setsAt) && !Number.isNaN(Date.parse(setsAt)) ? { setsAt } : {};
  return { ...at, sets: sets.map((s) => s.map((c) => c && { ability: c.ability, level: c.level })) };
});

const stardust = object((v) => {
  const out = {};
  take(out, v, 'grade', whole(15));
  take(out, v, 'levels', (list) => (Array.isArray(list) && list.length <= 15 && list.every((n) => whole(10)(n) !== undefined) ? [...list] : undefined));
  take(out, v, 'enabled', (list) => (Array.isArray(list) && list.every((n) => SWITCHED.includes(n)) ? SWITCHED.filter((n) => list.includes(n)) : undefined));
  take(out, v, 'supportDamage', (n) => (isNumber(n) && n >= 0 && n <= 100 ? n : undefined));
  return Object.keys(out).length ? out : undefined;
});

/** Throws when the packed skill ranks are wrong; decodeGear() reports that as a broken code. */
export function normalizeGear(gear) {
  const out = {};
  const fields = {
    v: (v) => (isNumber(v) ? v : undefined), metaRule: whole(99), capturedAt: text, mogugi: text, name: text,
    panel, profile, items: entries, farm, ogham, totems: entries, skillRanks: ranks, egoWeapons: egos, conditions, blessing, magicCircles: circles, stardust, extraSets,
  };
  for (const [key, make] of Object.entries(fields)) take(out, gear, key, make);
  return out;
}
