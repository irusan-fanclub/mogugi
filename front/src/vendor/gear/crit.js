// The critical rate that counts: the smaller of the panel and the cap, then what an ego weapon adds over the cap.
// The cap and its parts are confirmed by a player (55.5% with everything) and in iruneko knowledge/combat/critical-rate-cap.md, not read in the client.
import { egoList, talentList } from './bonuses.js';
import { displayed } from './info.js';
import { weaponPockets } from './sources.js';

const BASE_CAP = 33;
const PER_PERCENT = 100; // critical_rate_bonus +250 is 2.5%, which makes the confirmed 7.5% of all talents

const list = (v) => (Array.isArray(v) ? v : []);
const round = (v) => Math.round(v * 100) / 100;
const capOfModel = (data, id) => list(data.farm.items[id])
  .reduce((n, e) => n + (Number(/^暴擊率?上限增加\s*\+?([\d.]+)%?$/.exec(e.raw ?? '')?.[1]) || 0), 0);

/**
 * { value, parts, missing }. The part of the arcana levels is what the server sends at login; the client has no table of it.
 * value null: the code does not have that part. missing: smaller parts it lacks.
 */
export function critCap(gear, data) {
  const arcana = gear.panel?.limits?.critical;
  const missing = [];
  if (!Array.isArray(gear.profile?.talent?.ownedTitleIds)) missing.push('才能');
  if (!Array.isArray(gear.farm)) missing.push('農場');
  if (!Number.isFinite(arcana)) return { value: null, parts: [], missing };
  const talents = talentList(gear, data).flatMap((t) => t.unmapped)
    .reduce((n, raw) => n + (Number(/^critical_rate_bonus\s*\+?([\d.]+)$/i.exec(raw)?.[1]) || 0) / PER_PERCENT, 0);
  // Two of the same model count once.
  const models = new Set(list(gear.farm).map((f) => data.farm.facilities[f.facility]));
  const parts = [
    { label: '基礎', value: BASE_CAP }, { label: '才能等級獎勵', value: round(talents) }, { label: '秘法等級獎勵', value: arcana },
    { label: '結界模型', value: Math.max(0, ...[...models].map((id) => capOfModel(data, id))) },
  ];
  return { value: round(parts.reduce((n, p) => n + p.value, 0)), parts, missing };
}

/** "武器最終暴擊機率[5%]增加 (超過上限套用)" of the ego weapons in the hands. */
export function finalCrit(gear, data, weaponSet) {
  const held = weaponPockets(weaponSet);
  return egoList(gear, data).filter((e) => held.includes(e.pocket)).flatMap((e) => e.rows)
    .reduce((n, r) => n + (r.level > 0 ? Number(/最終暴擊機率[^[]*\[\*?([\d.]+)%\]/.exec(r.description ?? '')?.[1]) || 0 : 0), 0);
}

/** What critOf() needs, for the model. */
export const critParts = (gear, data, { totals, weaponSet }) => ({ rate: totals.critRate.value, cap: critCap(gear, data), final: finalCrit(gear, data, weaponSet) });

/** { panel, value, cap, final }. value: what counts, or null when the panel number or the cap is not known. */
export function critOf({ rate, cap, final }) {
  const panel = rate === null ? null : displayed('critRate', rate);
  return { panel, cap, final, value: panel === null || cap.value === null ? null : round(Math.min(panel, cap.value) + final) };
}
