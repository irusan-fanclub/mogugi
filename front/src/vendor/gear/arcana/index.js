import elementalKnight from './elemental-knight.js';
import bishop from './bishop.js';
import darkMage from './dark-mage.js';
import alchemicArcher from './alchemic-archer.js';
import sacredGuard from './sacred-guard.js';
import blastLancer from './blast-lancer.js';
import variableGunner from './variable-gunner.js';
import forbiddenAlchemist from './forbidden-alchemist.js';
import melodicPuppeteer from './melodic-puppeteer.js';
import furyFighter from './fury-fighter.js';

/**
 * What an arcana has of its own, a file for each named after class_name of the arcana table. The definitions are plain data and import nothing.
 * name: as in the arcana table. support: 'ready' (the player decides), 'trial' (rates not compared with real damage) or 'panel' (stats only).
 * korean: whether the formulas of the rates are those of the Korean calculator, which the page then says.
 * unsure: names of what that calculator does not have. differs: where it says something else than the tw text or files. Both are told below the table.
 * headline: the stats that come first, and the attack of the overview. others: stats of no use to the arcana, folded away at the end; leave out the ones in doubt.
 * rates: skill rates, or null. code: the ability shared by reforges, echo stones and ogham; circle: field of the
 *   magic circle bonus; borrows: the talent skill whose damage an arcana skill also deals (see borrow() in rates.js); sets: { set_element_id: % } of the sets that raise the final damage; fromClient: the way the parts combine was read in the game client (tw v175), for the others adding up is an assumption.
 *   leftOut: names of what raises the damage too and is not in the number, told once below the table.
 *   oghamCode: the ability of ogham runes when it is not code; relicVar: the variable a relic must raise, for a skill with several parts; weapon, weaponAdd: fields of WEAPON_OWN; weapon can be a list, each multiplying.
 *   also: { [ability code]: name } of more reforges that add; setsAdd: sets in % points of the rate; weaponSetsOnly: `sets` counts only the ones the weapon itself completes;
 *   fixed: { label: % } added to the rate;
 *   bothHands: the erg and the own numbers of the off hand add to those of the main hand; relicScale: what one of the relic is worth in %; relicHits: how many times the relic counts; relicTimes: the relic multiplies, by a factor;
 *   factors: names in `factors`; brief: false keeps the row out of the overview; source: its name in the source table, when not name.
 * factors: { [name]: what multiplies rates of several skills }: skill, var, scale and race of the number, whole when it is the factor itself (200% = twice) and not an increase; sync: { column, text, holds, cap: column };
 *   per: a variable that multiplies the number and its reforges, for the ones in metres; plus: other factors that add to this one; fixed: { label: % }; times: the factor itself;
 *   seconds: the number is a time that multiplies the damage of each second; ratio: a stat of the alchemy damage against the mean of the four, nothing else counts then;
 *   grows: { by: a factor, skill, vars } the sum rises by these variables of the skill times that factor;
 *   bothHands as above; apart: `sets` without the ones the weapon itself completes;
 *   code, erg, darkErg, sets, weapon as for a rate; relic: the skill of the relic; holds: hands of weaponHand(). The parts of one factor add up.
 * boosts: what the sync multiplies rates by; holds as above. sum: the ones of a rate add up before they multiply.
 * conditions: what the numbers take for granted, told below the table.
 * circles: { [circle field]: the skill variable a magic circle raises }, or null.
 * sync: what the client adds for the arcana sync: { kind: weapon kind, 'alchemy' or 'magic', column of arcana_level, hands: of weaponHand(), share: { column, text } the magic attack turned into damage }, or null.
 * derived: names of the numbers in derived.js that belong to the arcana.
 * figures: numbers of its parts that take the place of the attack and the cells in the overview, [{ key, part, label, unit, forGear: whether the titles and the main hand shown are of that gear }].
 * highlights: more cells of the overview, names of HIGHLIGHTS in overview.js. short: the name of a rate there; rates of the same short name are hits of one use and are added up.
 * holds: weapon kinds the rates need in the main hand, as in ranking; a rate of another weapon has holds of its own.
 * party: { [name in party.js]: keys of the rankings its numbers take their extra equipment sets by }, for an arcana that has numbers for its party instead of rates, or null.
 * ranking: the main skills the extra equipment sets are ranked by (ranking.js), or null: { name, skill, holds: weapon kinds the skill needs, what: a word on the number }, with
 *   rows: keys of rates that make one use, attack: what they are rates of, 'physical', 'magic', 'alchemy' or 'puppet'; without it the rate itself is ranked; note: told below;
 *   or key, part: a name in party.js, keys: of rows there, the first with a number, at: which of its values, unit.
 * color, emblem: of the title bar of the overview: a #rrggbb the user agreed to, and the skill whose picture stands for the arcana (gamedata has no picture of an arcana).
 * command: the command of 普洛貓 for the arcana, a name in commands.js, or null.
 */
const NOTHING = { name: null, support: 'panel', korean: false, unsure: [], differs: [], headline: ['attackMax', 'attackMin'], others: [], rates: null, party: null, ranking: null, circles: null, sync: null, derived: [], command: null, highlights: ['balance'], color: null, emblem: null };
const ARCANA = Object.fromEntries([elementalKnight, bishop, darkMage, alchemicArcher, sacredGuard, blastLancer, variableGunner, forbiddenAlchemist, melodicPuppeteer, furyFighter]
  .map((a) => [a.id, { ...NOTHING, ...a }]));

/** All arcana of the game, in the order of their ids. */
export const allArcana = Object.values(ARCANA);

/** classId comes from the code, so it can be anything. An arcana without a definition still has the stat panel. */
export const arcanaOf = (classId) => (Object.hasOwn(ARCANA, classId) ? ARCANA[classId] : NOTHING);
