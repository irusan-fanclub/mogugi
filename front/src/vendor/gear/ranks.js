// Skill ranks in a code: { rank: [first id, step to the next id, …] }, much shorter than { id: rank } because most skills
// share a rank. mogugi writes it with packRanks(); normalize.js reads both forms.
const TOP = 18;
const MAX_SKILLS = 5000;

const isStep = (n) => Number.isSafeInteger(n) && n > 0;

/** { id: rank } → { rank: steps }. Ranks that do not fit the packed form are returned unchanged. */
export function packRanks(ranks) {
  const entries = Object.entries(ranks).map(([id, rank]) => [Number(id), rank]).sort((a, b) => a[0] - b[0]);
  if (entries.length > MAX_SKILLS || !entries.every(([id, rank]) => isStep(id) && Number.isInteger(rank) && rank >= 0 && rank <= TOP)) return ranks;
  const out = {};
  const last = {};
  for (const [id, rank] of entries) {
    (out[rank] ??= []).push(id - (last[rank] ?? 0));
    last[rank] = id;
  }
  return out;
}

export const isPacked = (v) => Object.values(v).some(Array.isArray);

/** The reverse of packRanks(). Throws when the text cannot have come from it. */
export function unpackRanks(packed) {
  const out = {};
  let count = 0;
  for (const [rank, steps] of Object.entries(packed)) {
    if (!/^(?:\d|1[0-8])$/.test(rank) || !Array.isArray(steps)) throw new Error('broken');
    count += steps.length;
    if (count > MAX_SKILLS) throw new Error('broken');
    let id = 0;
    for (const step of steps) {
      id += isStep(step) ? step : NaN;
      if (!Number.isSafeInteger(id) || Object.hasOwn(out, id)) throw new Error('broken');
      out[id] = Number(rank);
    }
  }
  return out;
}
