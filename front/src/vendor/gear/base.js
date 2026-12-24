// The base of a character: what the server sends, and what we can explain of it (start values, levels, skill ranks and arcana levels).
import { ownBase } from './growth.js';
import { raceOf } from './info.js';

const STATS = ['life', 'mana', 'stamina', 'str', 'int', 'dex', 'will', 'luck']; // the order of stat_bonus
/** The skill 暴擊: its var1 is the critical damage at that rank, 150 at rank 1. It does not add up over the ranks as the bonuses do. */
const CRITICAL = 23003;
const clean = (stats) => Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, Math.round(v * 100) / 100]).filter(([, v]) => v));

/** Names of skill rank 1 and up, as the game writes them. */
export const RANK_NAMES = ['F', 'E', 'D', 'C', 'B', 'A', '9', '8', '7', '6', '5', '4', '3', '2', '1', '1 段', '2 段', '3 段'];
/** 段位 A, or 2 段. */
export const rankText = (rank) => { const name = RANK_NAMES[rank - 1] ?? `#${rank}`; return name.endsWith('段') ? name : `段位 ${name}`; };

const GROWTH_IDS = { 等級: 'level', 探險等級: 'explo' };

export function growthRows(gear, data) {
  if (!gear.panel) return [];
  const { start, rows, missing } = ownBase(gear);
  const talent = data.talents[gear.profile?.trainingTalent]?.local_name ?? '';
  return [{ label: '', name: '初始值', stats: start }, ...rows.map((r) => ({ label: talent, name: `${r.label} ${r.level}`, stats: clean(r.stats), ...(r.level > 1 && {
    id: GROWTH_IDS[r.label], children: [{ label: '', name: '每級成長', stats: clean(r.common) }, { label: '修練才能', name: talent || null, stats: clean(r.own) }] }) })),
    ...(missing.length ? [{ label: '', name: `沒讀到${missing.join('、')}，無法計算等級成長`, stats: {} }] : [])];
}

const summedRanks = new WeakMap();
/** The ranks stay the same with every extra equipment set, and adding them up is most of the work of a source table: kept by the ranks. */
export function skillRows(gear, data) {
  const race = raceOf(gear);
  if (!gear.skillRanks) return [];
  const last = summedRanks.get(gear.skillRanks);
  if (last?.data === data && last.race === race) return last.rows.map((r) => ({ ...r }));
  const rows = sumRanks(gear, data, race);
  summedRanks.set(gear.skillRanks, { data, race, rows });
  return rows.map((r) => ({ ...r }));
}

function sumRanks(gear, data, race) {
  const rows = [];
  for (const [id, rank] of Object.entries(gear.skillRanks)) {
    const sum = {};
    for (let level = 1; level <= rank; level++) {
      const r = data.rank(id, level, race);
      if (r) for (const stat of STATS) if (r[`bonus_${stat}`]) sum[stat] = (sum[stat] ?? 0) + r[`bonus_${stat}`];
    }
    if (Number(id) === CRITICAL && data.rank(id, rank, race)?.var1) sum.critDamage = data.rank(id, rank, race).var1;
    if (Object.keys(sum).length) rows.push({ label: '技能', rank, name: data.skills[id]?.local_name ?? `#${id}`, stats: clean(sum) });
  }
  return rows;
}

/** Whether the critical damage of the skill is in the base; a character who has not learned it lacks nothing. */
export const knowsCritical = (gear, data) => Boolean(gear.panel && gear.skillRanks && (!gear.skillRanks[CRITICAL] || data.rank(CRITICAL, gear.skillRanks[CRITICAL], raceOf(gear))?.var1));

/** One row per arcana the character has, with its classId. */
export function arcanaLevelRows(gear, data) {
  return (gear.profile?.multiClass?.classes ?? []).map((c) => {
    const level = data.arcanaLevel(c.exp);
    const values = String(data.arcanaBonus(c.classId, level, raceOf(gear))?.stat_bonus ?? '').split('|').map(Number);
    return { classId: c.classId, label: level === null ? '等級未知' : `Lv.${level}`, name: data.arcana[c.classId]?.local_name ?? `#${c.classId}`,
      stats: clean(Object.fromEntries(STATS.map((stat, i) => [stat, values[i] || 0]))) };
  });
}

/** { classId, label, name, stats } of the sync level of the current arcana, or null when it gives none of the stats of the base. */
export function syncRow(gear, data) {
  const stats = syncStats(gear, data);
  const { classes, currentClassId } = gear.profile?.multiClass ?? {};
  if (!Object.keys(stats).length) return null;
  return { classId: currentClassId, label: `同步 Lv.${classes.find((c) => c.classId === currentClassId).arcanaLevel}`, name: data.arcana[currentClassId]?.local_name ?? `#${currentClassId}`, stats };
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

/**
 * The rows of the base, which add up to characterBase(): with the base of the server the last one is what we cannot explain.
 * A row that is a sum has children, [{ label, name, stats }], which add up to it, and an id: level, explo, skill, arcana or sync.
 */
export function baseRows(gear, data, mode = BASE_MODE) {
  if (!gear.panel) return [];
  const summed = (id, name, children) => ({ label: '', name, stats: clean(add(children)), ...(children.length && { id, children }) });
  const rows = [...growthRows(gear, data), summed('skill', '技能加成', skillRows(gear, data).map(({ rank, name, stats }) => ({ label: rankText(rank), name, stats }))), summed('arcana', '秘法等級加成', arcanaLevelRows(gear, data))];
  const sync = syncRow(gear, data);
  if (sync) rows.push(summed('sync', '秘法同步加成', [sync]));
  if (!gear.skillRanks) rows.push({ label: '', name: '沒讀到技能段位，無法計算技能加成', stats: {} });
  if (mode !== 'packet') return rows;
  const known = add(rows);
  // Without the block of the server nothing of the character is known. It has no critical damage, so there is nothing to compare that with.
  const packet = packetBase(gear);
  for (const row of rows.flatMap((r) => [r, ...(r.children ?? [])])) row.stats = Object.fromEntries(Object.entries(row.stats).filter(([k]) => k in packet || k === 'critDamage'));
  return [...rows, { label: '', name: '未知差值', stats: clean(Object.fromEntries(Object.entries(packet).map(([k, v]) => [k, v - (known[k] ?? 0)]))) }];
}

/** What the code lacks to work the base out. */
export const missingBase = (gear) => (gear.panel ? [...ownBase(gear).missing, ...(gear.skillRanks ? [] : ['技能段位'])] : []);
