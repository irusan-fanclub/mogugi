// What a character has without skills, arcana and gear: the start values and what levels add.
// The tables are the same in tw v171 and v175 and are not in gamedata: look at them again for a new version.
//
// Two snapshots of one giant, exploration level 1 then 4 and age 10 then 12: strength, dexterity and will rose by 2.25 and luck by 3,
// which is three levels and nothing for the age. So AgeTable.xml and JobAgeTable.xml are not used here.
// Taking off all of this, the skills and the arcana leaves will 7 and luck 6 for three characters of level 133, 172 and 200 with
// exploration level 15, 1 and 50. What that rest is, and more of the other stats, is not known.

const STATS = ['str', 'int', 'dex', 'will', 'luck', 'life', 'mana', 'stamina'];
/** RaceStatTable.xml: the three races have the same numbers. */
const START = { str: 55, int: 48, dex: 58, will: 57, luck: 47, life: 107, mana: 98, stamina: 102 };
/** LevelupTable.xml: one level of any character. */
const LEVEL = { str: 0.75, int: 0.75, dex: 0.75, will: 0.75, luck: 0.75, life: 1, mana: 1, stamina: 1 };
/** JobLevelupTable.xml by talent id (talentdesc.xml): what one level adds on top. The game counts all levels with the current training talent. */
export const TALENT_GROWTH = {
  __proto__: null,
  0: { life: 0.25, stamina: 0.25 }, // travel
  1: { str: 0.5 }, // combat
  2: { int: 0.5 }, // magic
  3: { dex: 0.5 }, // archery
  4: { luck: 0.5 }, // commerce
  5: { mana: 0.5, stamina: 0.5 }, // battlealchemy
  6: { will: 0.5 }, // fight
  7: { life: 0.25, stamina: 0.25 }, // music
  8: { str: 0.25, dex: 0.5 }, // puppet
  9: { str: 0.5 }, // lance
  10: { int: 0.5 }, // bless
  11: { mana: 0.5, stamina: 0.5 }, // transmutealchemy
  12: { dex: 0.25, stamina: 0.25 }, // cook
  13: { dex: 0.25, stamina: 0.25 }, // blacksmith
  14: { dex: 0.25, stamina: 0.25 }, // sewing
  15: { mana: 0.25, stamina: 0.25 }, // pharmacy
  16: { stamina: 0.5 }, // carpentry
  17: { str: 0.25, int: 0.25 }, // dualgun
  18: { str: 0.25, will: 0.25 }, // ninja
  19: { dex: 0.25, luck: 0.25 }, // chainslash
  20: { will: 0.25, luck: 0.25 }, // pethandling
  21: { int: 0.25, dex: 0.25 }, // magigraphy
  22: { int: 0.25, luck: 0.25 }, // astrology
  23: { int: 0.25, dex: 0.25 }, // lifeastrology
  100: { int: 0.5, will: 0.25, mana: 0.25 }, // druid
  101: { int: 0.25, dex: 0.5, stamina: 0.25 }, // boreadae
  102: { str: 0.25, int: 0.25, life: 0.25, mana: 0.25, stamina: 0.25 }, // vate
  103: { str: 0.25, dex: 0.5, stamina: 0.25 }, // masterchef
  104: { int: 0.25, will: 0.25, luck: 0.25 }, // treasurehunter
};

/** { start, rows: [{ label, level, stats, common, own }], missing }. stats: common, which every talent gets, and own, of the training talent. Levels start at 1, which adds nothing; missing: what the code does not have. */
export function ownBase(gear) {
  const talent = TALENT_GROWTH[gear.profile?.trainingTalent];
  const levels = [['等級', gear.panel?.level], ['探險等級', gear.panel?.exploLevel]];
  const known = levels.filter(([, level]) => level >= 1);
  const missing = [...(talent ? [] : ['修練才能']), ...levels.filter((l) => !known.includes(l)).map(([label]) => label)];
  const gained = (level, each) => Object.fromEntries(STATS.map((k) => [k, (level - 1) * each(k)]).filter(([, v]) => v));
  const row = ([label, level]) => ({ label, level, stats: gained(level, (k) => LEVEL[k] + (talent[k] ?? 0)), common: gained(level, (k) => LEVEL[k]), own: gained(level, (k) => talent[k] ?? 0) });
  return { start: START, rows: talent ? known.map(row) : [], missing };
}
