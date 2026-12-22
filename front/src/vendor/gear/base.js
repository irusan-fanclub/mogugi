// The base of a character: what the server sends, and what we can explain of it (start values, levels, skill ranks and arcana levels).
import { ownBase } from './growth.js';
import { raceOf } from './info.js';

const STATS = ['life', 'mana', 'stamina', 'str', 'int', 'dex', 'will', 'luck']; // the order of stat_bonus
const clean = (stats) => Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, Math.round(v * 100) / 100]).filter(([, v]) => v));

export function growthRows(gear, data) {
  if (!gear.panel) return [];
  const { start, rows, missing } = ownBase(gear);
  const talent = data.talents[gear.profile?.trainingTalent]?.local_name ?? '';
  return [{ label: '', name: '初始值', stats: start }, ...rows.map((r) => ({ label: talent, name: `${r.label} ${r.level}`, stats: clean(r.stats) })),
    ...(missing.length ? [{ label: '', name: `沒讀到${missing.join('、')}，無法計算等級成長`, stats: {} }] : [])];
}

export function skillRows(gear, data) {
  const race = raceOf(gear);
  const rows = [];
  for (const [id, rank] of Object.entries(gear.skillRanks ?? {})) {
    const sum = {};
    for (let level = 1; level <= rank; level++) {
      const r = data.rank(id, level, race);
      if (r) for (const stat of STATS) if (r[`bonus_${stat}`]) sum[stat] = (sum[stat] ?? 0) + r[`bonus_${stat}`];
    }
    if (Object.keys(sum).length) rows.push({ label: '技能', name: data.skills[id]?.local_name ?? `#${id}`, stats: clean(sum) });
  }
  return rows;
}

/** One row per arcana the character has, with its classId. */
export function arcanaLevelRows(gear, data) {
  return (gear.profile?.multiClass?.classes ?? []).map((c) => {
    const level = data.arcanaLevel(c.exp);
    const values = String(data.arcanaBonus(c.classId, level, raceOf(gear))?.stat_bonus ?? '').split('|').map(Number);
    return { classId: c.classId, label: level === null ? '等級未知' : `Lv.${level}`, name: data.arcana[c.classId]?.local_name ?? `#${c.classId}`,
      stats: clean(Object.fromEntries(STATS.map((stat, i) => [stat, values[i] || 0]))) };
  });
}

/**
 * What the sync level of the current arcana gives; the levels of the others give nothing (three characters fit this and not the sum of all).
 * The first eight places of stat_bonus are those of the arcana levels. What the later ones are is not known (the gunslinger has 5 in place 14): left out.
 */
function syncStats(gear, data) {
  const { classes, currentClassId } = gear.profile?.multiClass ?? {};
  const level = classes?.find((c) => c.classId === currentClassId)?.arcanaLevel;
  const values = String(data.arcanaSync(currentClassId, level)?.stat_bonus ?? '').split('|').map(Number);
  return clean(Object.fromEntries(STATS.map((stat, i) => [stat, values[i] || 0])));
}

const add = (rows) => rows.reduce((sum, { stats }) => { for (const [k, v] of Object.entries(stats)) sum[k] = (sum[k] ?? 0) + v; return sum; }, {});

/**
 * 'packet': the base of the server counts, and what we can explain of it is only shown. 'computed': only what we can explain counts.
 * It stays 'packet' until more characters show a rest near 0; this line is all there is to change.
 */
export const BASE_MODE = 'packet';

const ATTRIBUTES = ['str', 'int', 'dex', 'will', 'luck'];
function packetBase(gear) {
  const { parts } = gear.panel ?? {};
  return Object.fromEntries(STATS.map((k) => [k, ATTRIBUTES.includes(k) ? parts?.[k]?.[0] : parts?.base?.[k]]).filter(([, v]) => Number.isFinite(v)));
}

/** { [stat]: value }, a stat left out when unknown: what counts, and what "a share of the base" is taken of. */
export function characterBase(gear, data, mode = BASE_MODE) {
  if (mode === 'packet' || !gear.panel) return packetBase(gear);
  return add([...growthRows(gear, data), ...skillRows(gear, data), ...arcanaLevelRows(gear, data), { stats: syncStats(gear, data) }]);
}

/** The rows of the base, which add up to characterBase(): with the base of the server the last one is what we cannot explain. */
export function baseRows(gear, data, mode = BASE_MODE) {
  if (!gear.panel) return [];
  const rows = [...growthRows(gear, data), { label: '', name: '技能加成', stats: clean(add(skillRows(gear, data))) }, { label: '', name: '秘法等級加成', stats: clean(add(arcanaLevelRows(gear, data))) }];
  const sync = syncStats(gear, data);
  if (Object.keys(sync).length) rows.push({ label: '', name: '秘法同步加成', stats: sync });
  if (!gear.skillRanks) rows.push({ label: '', name: '沒讀到技能段位，無法計算技能加成', stats: {} });
  if (mode !== 'packet') return rows;
  const known = add(rows);
  // Without the block of the server nothing of the character is known.
  const packet = packetBase(gear);
  for (const row of rows) row.stats = Object.fromEntries(Object.entries(row.stats).filter(([k]) => k in packet));
  return [...rows, { label: '', name: '未知差值', stats: clean(Object.fromEntries(Object.entries(packet).map(([k, v]) => [k, v - (known[k] ?? 0)]))) }];
}

/** What the code lacks to work the base out. */
export const missingBase = (gear) => (gear.panel ? [...ownBase(gear).missing, ...(gear.skillRanks ? [] : ['技能段位'])] : []);
