import bishop from './bishop.js';
import darkMage from './dark-mage.js';
import alchemicArcher from './alchemic-archer.js';
import blastLancer from './blast-lancer.js';
import variableGunner from './variable-gunner.js';
import forbiddenAlchemist from './forbidden-alchemist.js';
import melodicPuppeteer from './melodic-puppeteer.js';

/**
 * What an arcana has of its own, a file for each named after class_name of the arcana table. The definitions are plain data and import nothing.
 * headline: the stats that come first, and the attack of the overview. others: stats of no use to the arcana, folded away at the end; leave out the ones in doubt.
 * rates: skill rates, or null. code: the ability shared by reforges, echo stones and ogham; circle: field of the
 *   magic circle bonus; borrows: the talent skill whose damage an arcana skill also deals (see borrow() in rates.js); sets: { set_element_id: % } of the sets that raise the final damage; fromClient: the way the parts combine was read in the game client (tw v175), for the others adding up is an assumption.
 *   leftOut: names of what raises the damage too and is not in the number, told once below the table.
 *   oghamCode: the ability of ogham runes when it is not code; relicVar: the variable a relic must raise, for a skill with several parts; weapon, weaponAdd: fields of WEAPON_OWN.
 * circles: { [circle field]: the skill variable a magic circle raises }, or null.
 * sync: what the client adds for the arcana sync: { kind: weapon kind or 'alchemy', column of arcana_level }, or null.
 * derived: names of the numbers in derived.js that belong to the arcana.
 * highlights: more cells of the overview, names of HIGHLIGHTS in overview.js. short: the name of a rate there; rates of the same short name are hits of one use and are added up.
 * color, emblem: of the title bar of the overview: a #rrggbb the user agreed to, and the skill whose picture stands for the arcana (gamedata has no picture of an arcana).
 * command: the command of 普洛貓 for the arcana, a name in commands.js, or null.
 */
const NOTHING = { headline: ['attackMax', 'attackMin'], others: [], rates: null, circles: null, sync: null, derived: [], command: null, highlights: ['balance'], color: null, emblem: null };
const ARCANA = Object.fromEntries([bishop, darkMage, alchemicArcher, blastLancer, variableGunner, forbiddenAlchemist, melodicPuppeteer]
  .map((a) => [a.id, { ...NOTHING, ...a }]));

/** classId comes from the code, so it can be anything. An arcana without a definition still has the stat panel. */
export const arcanaOf = (classId) => (Object.hasOwn(ARCANA, classId) ? ARCANA[classId] : NOTHING);
