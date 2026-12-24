// Magic circle sets: up to 4 sets of 3 cells. Only one set is in use at a time, and the code does not tell which.
import { shown } from './detail.js';

/** `addskillvar(54303, var2, *5);` → `SkillVar2:54303`. Some rows have no spaces. */
const codeOf = (ability) => (/addskillvar\(\s*(\d+)\s*,\s*var(\d+)\s*,/i.exec(ability?.ability_code ?? '')?.slice(1) ?? []).reverse().join(':').replace(/^(?=\d)/, 'SkillVar');
/** The step in the text is in the unit the player sees: 0.5 seconds where the ability has 500. */
const STEP = /\[\*([\d.]+)\]/g;
const stepOf = (ability) => Number(/\[\*([\d.]+)\]/.exec(ability?.description ?? '')?.[1] ?? NaN);
const textOf = (ability, level) => ability.description.replace(/\s*\(\*1等級\)\s*$/, '').replace(STEP, (_, n) => shown(Number(n) * level));

/**
 * The sets of the code and what the one in use adds, or null when the code has no sets or the arcana takes no circles.
 * choice: index of a set, 'none', or 'auto', the first set about a skill of the arcana.
 * values: { [circle field]: number }; a field that may lack a part is left out. missing: abilities the tables lack.
 */
export function pickCircles(gear, data, arcana, choice = 'auto') {
  const given = gear.magicCircles?.sets;
  if (!Array.isArray(given) || !arcana.circles) return null;
  const fields = Object.entries(arcana.circles);
  const skills = new Set([...(arcana.rates ?? []).map((r) => r.skill), ...fields.map(([, code]) => Number(code.split(':')[1]))]);
  const known = (cell) => data.circles[cell.ability]?.description;
  const sets = given.map((cells) => ({
    relevant: cells.some((c) => c && skills.has(data.circles[c.ability]?.skill_id)),
    cells: cells.map((c) => c && { id: c.ability, level: c.level, text: known(c) ? textOf(data.circles[c.ability], c.level) : null }),
  }));
  const first = sets.findIndex((s) => s.relevant);
  const auto = first < 0 ? null : first;
  const chosen = choice === 'none' ? null : sets[choice] ? choice : auto;
  // Without a set in use, an ability we cannot read could be the one that matters.
  const looked = choice === 'none' ? [] : chosen === null ? given.flat() : given[chosen];
  const missing = [...new Set(looked.filter((c) => c && !known(c)).map((c) => (c.ability ? `魔法陣 #${c.ability}` : '魔法陣的能力')))];
  const used = (chosen === null ? [] : given[chosen]).filter((c) => c && known(c));
  const values = {};
  for (const [field, code] of fields) {
    const mine = used.filter((c) => codeOf(data.circles[c.ability]) === code);
    if (mine.length || !missing.length) values[field] = Math.round(mine.reduce((n, c) => n + stepOf(data.circles[c.ability]) * c.level, 0) * 100) / 100;
  }
  return { sets, auto, chosen, values, missing };
}
