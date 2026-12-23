// Which stats come first in the stat panel and the source table. The arcana decides what is large and what is folded away.
import { STATS } from './info.js';

const GROUPS = [
  ['damage', ['critRate', 'critDamage', 'extraDamage', 'arcanaDamage', 'balance', 'armorPierce', 'attackMax', 'attackMin', 'magicAttack', 'alchemyFire', 'alchemyWater', 'alchemyWind', 'alchemyEarth']],
  ['attributes', ['str', 'int', 'dex', 'will', 'luck']],
  ['pools', ['life', 'mana', 'stamina']],
  ['defence', ['defense', 'protection', 'magicDefense', 'magicProtection']],
];

/** [{ id, keys }], every stat once: headline, damage, attributes, pools, defence, and others, which start folded. */
export function statGroups({ headline, others }) {
  const placed = new Set([...headline, ...others]);
  return [{ id: 'headline', keys: headline }, ...GROUPS.map(([id, keys]) => ({ id, keys: keys.filter((k) => !placed.has(k)) })), { id: 'others', keys: others }];
}

/**
 * Columns of the source table: { key, label, unit, value }. value: a derived number, which is not in the totals.
 * A derived one stands behind the headline, or with after behind the stat of that key.
 */
export function tableColumns(arcana, derived, withOthers) {
  const extra = (list) => list.map(({ key, label, unit, value }) => ({ key, label, unit, value }));
  const stats = (groups) => groups.flatMap((g) => g.keys).flatMap((key) => [STATS.find((s) => s.key === key), ...extra(derived.filter((d) => d.after === key))]);
  const [headline, ...rest] = statGroups(arcana);
  return [...stats([headline]), ...extra(derived.filter((d) => !d.after)), ...stats(withOthers ? rest : rest.filter((g) => g.id !== 'others'))];
}
