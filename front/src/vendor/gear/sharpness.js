// The piercing level (銳利), which is not the armour pierce (防禦貫通) of the stats.
import { enchantCondition } from './conditions.js';
import { ITEM_KEYS } from './keys.js';
import { parseMeta } from './meta.js';
import { weaponPockets, wornItems } from './sources.js';

const PIERCING = 109;

/**
 * LP plus enchant lines 109, which is what the client shows on an item (iruneko itemrecord-metadata.md). That the worn items add up is assumed.
 * → { value, parts: [{ pocket, name, value }] }, or null when the weapon has no LP in the code: older codes left it out.
 */
export function sharpnessOf(gear, data, weaponSet) {
  const worn = wornItems(gear, weaponSet);
  const lp = ({ item }) => parseMeta(item.metadata, ITEM_KEYS).LP;
  const main = worn.find((e) => e.pocket === weaponPockets(weaponSet)[0]);
  if (!main || lp(main) === undefined) return null;
  const parts = worn.flatMap((e) => {
    const { item, pocket } = e;
    const lines = [[item.prefixEffects, item.enchantPrefix], [item.suffixEffects, item.enchantSuffix]]
      .flatMap(([list, id]) => (list ?? []).filter((l) => l.code === PIERCING && enchantCondition(l, null, data.optionsets[id], gear).met === true));
    return [{ pocket, name: data.names[item.id] ?? `#${item.id}`, value: Number(lp(e)) || 0 }, ...lines.map((l) => ({ pocket, name: '附魔', value: l.value }))].filter((p) => p.value);
  });
  return { value: parts.reduce((n, p) => n + p.value, 0), parts };
}

/**
 * One more column of the source table, like withCritCap(): { groups, column }. groups: copies with stats.sharpness and sum.sharpness.
 * An unknown level is null, in the column and on the main hand.
 */
export function withSharpness(groups, gear, data, weaponSet) {
  const key = 'sharpness';
  const out = groups.map((g) => ({ ...g, rows: g.rows.map((r) => ({ ...r, stats: { ...r.stats } })), sum: { ...g.sum } }));
  const found = sharpnessOf(gear, data, weaponSet);
  const [main] = weaponPockets(weaponSet);
  for (const { pocket, name, value } of found?.parts ?? [{ pocket: main, name: null, value: null }]) {
    let group = out.find((g) => g.rows.some((r) => r.pocket === pocket));
    if (!group) {
      group = out.find((g) => g.id === 'armour');
      group.rows.push({ label: '', name, pocket, stats: {} });
    }
    const { stats } = group.rows.find((r) => r.pocket === pocket);
    stats[key] = value === null ? null : (stats[key] ?? 0) + value;
    group.sum[key] = value === null ? null : (group.sum[key] ?? 0) + value;
  }
  return { groups: out, column: { key, after: 'armorPierce', label: '銳利', unit: '', value: found?.value ?? null } };
}
