import { LABEL, paramToStat } from './effects.js';
import { raceOf } from './info.js';

// Function codes of a condition, iruneko itemrecord-extraeffect.md「FuncCode」.
const FUNC = { above: 4, below: 5, least: 6, most: 7, equal: 8, rankIs: 13, rankLeast: 14, rankMost: 15, inCondition: 16, title: 17, supportRace: 21, trait: 30 };
const COMPARE = {
  [FUNC.above]: (v, n) => v > n, [FUNC.below]: (v, n) => v < n, [FUNC.least]: (v, n) => v >= n, [FUNC.most]: (v, n) => v <= n, [FUNC.equal]: (v, n) => v === n,
  [FUNC.rankIs]: (v, n) => v === n, [FUNC.rankLeast]: (v, n) => v >= n, [FUNC.rankMost]: (v, n) => v <= n, [FUNC.trait]: (v, n) => v >= n,
};
const PARAM_CODE = { level: 7, explolv: 87, cumulatedlevel: 110 };
const PANEL_FIELD = { 7: 'level', 87: 'exploLevel', 110: 'cumulatedLevel' };
const SUPPORT = { 1: 'elf', 2: 'giant' };

// How the text of an enchant (optionset.option_list) names them.
const BY_NAME = {
  __proto__: null, isgreaterequalskilllv: FUNC.rankLeast, islessequalskilllv: FUNC.rankMost, isgreaterequalspecializationlv: FUNC.trait,
  issupportrace: FUNC.supportRace, isincondition: FUNC.inCondition, isusingtitle: FUNC.title,
};
const BY_SIGN = { '>=': FUNC.least, '<=': FUNC.most };
const CLAUSE = /:\s*([^:;]*?)\s*:\s*SetParam\w*\(\s*(\w+)\s*,\s*\+?\(?\s*(-?\d+)(?:\s*~\s*(\d+))?/gi;
const between = (value, low, high) => value >= Number(low) && value <= Number(high ?? low);

/** Skill rank that holds the level of a trait: 10000 + n is skill 58000 + n, 10019 to 10021 are 58200 to 58202. */
const traitSkill = (id) => (id >= 10019 && id <= 10021 ? id + 48181 : id + 48000);

/** "IsSupportRace(2)" or "explolv>=15" → { func, a, need }, or null for a kind that is not known here. */
function parseClause(clause) {
  const call = /^(\w+)\s*\(\s*(\d+)\s*(?:,\s*(\d+)\s*)?\)$/.exec(clause);
  if (call) return BY_NAME[call[1].toLowerCase()] ? { func: BY_NAME[call[1].toLowerCase()], a: Number(call[2]), need: Number(call[3] ?? 0) } : null;
  const compare = /^(\w+)\s*([<>]=)\s*(\d+)$/.exec(clause);
  const a = compare && PARAM_CODE[compare[1].toLowerCase()];
  return a ? { func: BY_SIGN[compare[2]], a, need: Number(compare[3]) } : null;
}

/** Ranks and trait levels are in the high byte of b. Seen in packets: 6, 7, 14 to 17, 21 and 30; the rest is assumed alike. */
function fromCode({ func, a, b }) {
  return { func, a, need: [FUNC.rankIs, FUNC.rankLeast, FUNC.rankMost, FUNC.trait].includes(func) ? b >> 8 : b };
}

/** true, false, 'unread' (the code has no skill ranks) or null (cannot be told). */
function judge({ func, a, need }, gear) {
  if ([FUNC.rankIs, FUNC.rankLeast, FUNC.rankMost, FUNC.trait].includes(func)) {
    if (!gear.skillRanks) return 'unread';
    return COMPARE[func](gear.skillRanks[func === FUNC.trait ? traitSkill(a) : a] ?? -1, need);
  }
  if (COMPARE[func]) {
    const value = gear.panel?.[PANEL_FIELD[a]];
    return Number.isFinite(value) ? COMPARE[func](value, need) : null;
  }
  if (func === FUNC.supportRace) {
    if (SUPPORT[a] && raceOf(gear) === SUPPORT[a]) return true;
    const race = gear.profile?.supportRace;
    return race === undefined ? null : race === a;
  }
  if (func === FUNC.inCondition) return gear.conditions ? gear.conditions.some((c) => c.id === a) : null;
  if (func === FUNC.title) {
    const titles = gear.profile?.titles;
    if (titles?.titleId === a) return true;
    return !titles || titles.optionTitleId === a ? null : false; // whether the second title counts is not known
  }
  return null;
}

/** The line of the enchant's description about this effect, to show the player. */
function describe(value, stat, option) {
  const names = Object.keys(LABEL).filter((name) => LABEL[name] === stat);
  return String(option?.description ?? '').split(/\\n|\n/).find((text) => text.includes('時') && names.some((name) => text.includes(name))
    && [...text.matchAll(/(\d+)(?:\s*~\s*(\d+))?/g)].some(([, low, high]) => between(Math.abs(value), low, high)))?.trim();
}

/**
 * Whether a line of an enchant works. Newer codes say the kind of condition in cond. Older ones only have condSkill, which
 * holds a skill, a trait, a race or a level alike, so the text of the enchant has to tell.
 * → { met: true, false, 'unread' or null (cannot be told), skill: needs a higher rank of a skill, text }
 */
export function enchantCondition(line, stat, option, gear) {
  const { value, condSkill, condRank, cond } = line;
  if (cond ? cond.func === 10 : !condSkill) return { met: true };
  const id = cond?.a ?? condSkill;
  const clause = [...String(option?.option_list ?? '').matchAll(CLAUSE)].find(([, text, param, low, high]) => text
    && paramToStat(param) === stat && between(value, low, high) && (!text.includes('(') || new RegExp(`\\(\\s*${id}\\b`).test(text)))?.[1];
  const parsed = cond ? fromCode(cond) : clause ? parseClause(clause)
    : condRank !== undefined ? { func: FUNC.rankLeast, a: condSkill, need: condRank } : null;
  return { met: parsed ? judge(parsed, gear) : null, skill: parsed?.func === FUNC.rankLeast ? parsed.a : null,
    text: describe(value, stat, option) ?? clause ?? '條件不明' };
}
