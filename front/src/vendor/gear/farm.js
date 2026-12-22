import { parseMeta } from './meta.js';
import { sumEffects } from './sources.js';

// Enhancement keys of the special models; KEY + L is the times used, ETL the total.
const ENHANCE = {
  EST: 'str', EDX: 'dex', EIN: 'int', EWL: 'will', EAT: 'attackMax', EMA: 'magicAttack', ECD: 'critDamage', EBD: 'extraDamage',
};

function enhancement(text) {
  const effects = [];
  const unmapped = [];
  for (const [key, raw] of Object.entries(parseMeta(text))) {
    const value = Number(raw);
    if (!/^E[A-Z]{2}$/.test(key) || key === 'ETL' || !value) continue;
    if (ENHANCE[key]) effects.push({ stat: ENHANCE[key], value });
    else unmapped.push(`${key}:${raw}`);
  }
  return { effects, unmapped };
}

/**
 * One row per model that gives stats. Copies of a model do not stack: each stat takes its best copy.
 * data: { farm: { facilities: { [facility]: itemId }, items: { [itemId]: Effect[] } }, names }
 */
export function farmList(gear, data, manual = []) {
  const rows = new Map();
  for (const placed of Array.isArray(gear.farm) ? gear.farm : []) {
    if (!placed) continue;
    const itemId = data.farm.facilities[placed.facility] ?? null;
    const extra = enhancement(placed.text);
    const own = data.farm.items[itemId] ?? [];
    const stats = sumEffects([...own.filter((e) => e.stat), ...extra.effects]);
    const unmapped = [...own.filter((e) => e.raw).map((e) => e.raw), ...extra.unmapped];
    if (!Object.keys(stats).length && !unmapped.length) continue;
    const key = itemId ? `item:${itemId}` : `facility:${placed.facility}`;
    if (!rows.has(key)) rows.set(key, { key, itemId, name: data.names[itemId] ?? null, best: {}, unmapped: [] });
    const row = rows.get(key);
    for (const [stat, value] of Object.entries(stats)) row.best[stat] = Math.max(row.best[stat] ?? -Infinity, value);
    row.unmapped = [...new Set([...row.unmapped, ...unmapped])];
  }
  return [
    ...[...rows.values()].map(({ best, ...row }) => ({
      ...row, effects: Object.entries(best).map(([stat, value]) => ({ stat, value })),
    })),
    ...manual.map((m, i) => ({ key: `manual:${i}`, itemId: null, name: m.name, effects: m.effects, unmapped: [] })),
  ];
}

/** Different models add up. */
export function farmTotal(list) {
  return sumEffects(list.flatMap((row) => row.effects));
}
