// The critical rate that counts: the smaller of the panel and the cap, then what an ego weapon adds over the cap.
// The base of 30 is from a player: the game shows the cap nowhere, and no table or client text has a base. The other parts: iruneko
// knowledge/combat/critical-rate-cap.md. The cap is their plain sum.
import { egoList, talentList } from './bonuses.js';
import { displayed } from './info.js';
import { weaponPockets } from './sources.js';

const BASE_CAP = 30;
const PER_PERCENT = 100; // critical_rate_bonus +250 is 2.5%, which makes the confirmed 7.5% of all talents

const list = (v) => (Array.isArray(v) ? v : []);
const round = (v) => Math.round(v * 100) / 100;
const capOfModel = (data, id) => list(data.farm.items[id])
  .reduce((n, e) => n + (Number(/^暴擊率?上限增加\s*\+?([\d.]+)%?$/.exec(e.raw ?? '')?.[1]) || 0), 0);

/**
 * Every part of the cap: { label, value, missing, rows }. missing: the code does not have it, and value is 0.
 * rows: where it stands in the source table, [{ group, label, name, itemId, value }], group and the rest as in sourceTable().
 */
function capParts(gear, data) {
  const arcana = gear.panel?.limits?.critical;
  const talents = talentList(gear, data).map((t) => ({ group: 'talent', label: `Lv.${t.level}`, name: t.name,
    value: t.unmapped.reduce((n, raw) => n + (Number(/^critical_rate_bonus\s*\+?([\d.]+)$/i.exec(raw)?.[1]) || 0) / PER_PERCENT, 0) }));
  // Only the highest model counts, and two of the same model count once.
  const model = list(gear.farm).map((f) => data.farm.facilities[f?.facility]).map((itemId) => ({ group: 'farm', label: '農場', name: data.names[itemId] ?? null, itemId, value: capOfModel(data, itemId) }))
    .reduce((best, m) => (m.value > (best?.value ?? 0) ? m : best), null);
  const part = (label, rows, missing = false) => ({ label, value: round(rows.reduce((n, r) => n + r.value, 0)), missing, rows });
  const own = (label, group, name, rows, missing) => part(label, missing ? [{ group, label: '', name, value: 0 }] : rows, missing);
  return [
    part('基礎', [{ group: 'base', label: '', name: '暴擊率基礎上限', value: BASE_CAP }]),
    own('才能等級獎勵', 'talent', '才能等級獎勵', talents, !Array.isArray(gear.profile?.talent?.ownedTitleIds)),
    own('秘法等級獎勵', 'arcana', '秘法等級獎勵', [{ group: 'arcana', label: '', name: '秘法等級獎勵', value: arcana }], !Number.isFinite(arcana)),
    own('結界模型', 'farm', '結界模型', model ? [model] : [], !Array.isArray(gear.farm)),
  ];
}

/**
 * { value, parts, missing }. The part of the arcana levels is what the server sends at login; the client has no table of it.
 * value null: the code does not have that part. missing: smaller parts it lacks.
 */
export function critCap(gear, data) {
  const all = capParts(gear, data);
  const lacks = (label) => all.find((p) => p.label === label).missing;
  const missing = [...(lacks('才能等級獎勵') ? ['才能'] : []), ...(lacks('結界模型') ? ['農場'] : [])];
  if (lacks('秘法等級獎勵')) return { value: null, parts: [], missing };
  return { value: round(all.reduce((n, p) => n + p.value, 0)), parts: all.map(({ label, value }) => ({ label, value })), missing };
}

/**
 * The cap as one more column of the source table: { groups, column }. It is not one of STATS, so it is in no other list of stats.
 * groups: copies of the groups of sourceTable() with stats.critCap and sum.critCap. A number, null for a part the code lacks, absent where
 * there is none. A part whose source has no row gets one at the end of its group.
 * What the ego weapons in the hands add is a row of its own each, { name, sub, pocket, stats: { critCap } }, sub being the second line of the name.
 * It counts in the sums and in the last row (the user, 2026-12-23), but not in critCap().
 * column: for tableColumns(). value: the last row, null when the cap is not known. gap: the row of what no source explains, always null.
 */
export function withCritCap(groups, gear, data, weaponSet) {
  const key = 'critCap';
  const out = groups.map((g) => ({ ...g, rows: g.rows.map((r) => ({ ...r, stats: { ...r.stats } })), sum: { ...g.sum } }));
  for (const { missing, rows } of capParts(gear, data)) {
    for (const { group: id, label, name, itemId, value } of rows.filter((r) => missing || r.value)) {
      const group = out.find((g) => g.id === id);
      let row = group.rows.find((r) => (itemId === undefined ? r.label === label && r.name === name : r.itemId === itemId));
      if (!row) group.rows.push(row = { label, name, ...(itemId === undefined ? {} : { itemId }), stats: {} });
      row.stats[key] = missing ? null : round((row.stats[key] ?? 0) + value);
      group.sum[key] = missing ? null : round((group.sum[key] ?? 0) + value);
    }
  }
  for (const { pocket, name, value } of finalCritRows(gear, data, weaponSet)) {
    const group = out.find((g) => g.id === 'weapon');
    group.rows.push({ label: '', name: '精靈武器', sub: name, pocket, stats: { [key]: value } });
    group.sum[key] = round((group.sum[key] ?? 0) + value);
  }
  return { groups: out, column: { key, after: 'critRate', label: '暴擊率上限', unit: '%', value: withFinal(critCap(gear, data), finalCrit(gear, data, weaponSet)), gap: null } };
}

/**
 * The groups for detailOf(), out of { lists, groups } of sourceTable(), with what each adds to the cap under stats.critCap and sum.critCap.
 * A part the code lacks is left out. A list has the rows of the cap that only the group of its name has.
 */
export function detailGroups({ lists, groups }, gear, data, weaponSet) {
  const capped = withCritCap(groups, gear, data, weaponSet).groups.map((g) => ({ ...g, rows: g.rows.filter((r) => r.stats.critCap !== null) }));
  const withCap = (l) => {
    const own = capped.find((g) => g.id === l.id);
    return own?.sum.critCap ? { ...l, rows: [...l.rows, ...own.rows.filter((r) => r.stats.critCap)], sum: { ...l.sum, critCap: own.sum.critCap } } : l;
  };
  return [...lists.map(withCap), ...capped];
}

/** "武器最終暴擊機率[5%]增加 (超過上限套用)" of the ego weapons in the hands: [{ pocket, name, value }], name being that of the ability. */
function finalCritRows(gear, data, weaponSet) {
  const held = weaponPockets(weaponSet);
  return egoList(gear, data).filter((e) => held.includes(e.pocket)).flatMap((e) => e.rows.filter((r) => r.level > 0).map((r) => {
    const [, effect, value] = /(最終暴擊機率)[^[]*\[\*?([\d.]+)%\]/.exec(r.description ?? '') ?? [];
    return { pocket: e.pocket, name: r.name || effect, value: Number(value) || 0 };
  })).filter((r) => r.value);
}

export const finalCrit = (gear, data, weaponSet) => finalCritRows(gear, data, weaponSet).reduce((n, r) => n + r.value, 0);

/** The name of the ability that gives the final chance, as the source table has it. */
const finalName = (gear, data, weaponSet) => finalCritRows(gear, data, weaponSet)[0]?.name ?? '';

/** The cap the page shows: with what the ego weapon adds. */
const withFinal = (cap, final) => (cap.value === null ? null : round(cap.value + final));

/** What critOf() needs, for the model, and finalName, the name of the ability behind final. */
export const critParts = (gear, data, { totals, weaponSet }) => ({ rate: totals.critRate.value, cap: critCap(gear, data), final: finalCrit(gear, data, weaponSet), finalName: finalName(gear, data, weaponSet) });

/**
 * { panel, value, cap, final, total }. panel: what the panel has, without the ego weapon. cap: critCap(), without it too.
 * total: the cap to show, with it (final); null when the cap is not known.
 * value: what counts, the smaller of panel + final and total, or null when the panel number or the cap is not known.
 */
export function critOf({ rate, cap, final }) {
  const panel = rate === null ? null : displayed('critRate', rate);
  return { panel, cap, final, total: withFinal(cap, final), value: panel === null || cap.value === null ? null : round(Math.min(panel, cap.value) + final) };
}
