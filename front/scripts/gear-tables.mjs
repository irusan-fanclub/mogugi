// The tables the gear calculator reads (moguforge public/_shared/gear/data.js TABLES),
// copied into the lean sqlite as gd_<name> with the upstream column names.

// Same query as moguforge tools/gamedata/export.mjs.
const GEAR_ITEM_NAME_SQL = `SELECT item_id, local_name,
    CASE WHEN item_id IN (SELECT kit_item_id FROM farm_facility WHERE additional_bonus_id IS NOT NULL)
      THEN description END AS description
  FROM item
  WHERE local_name <> '' AND (category LIKE '/equip%' OR category LIKE '%totem%' OR category LIKE '%privatefarmkit%'
    OR item_id IN (SELECT kit_item_id FROM farm_facility))
  ORDER BY item_id`;

// Where the two names of an enchant differ, the game shows the second.
export const ENCHANT_NAME_SQL = "COALESCE(NULLIF(local_name2, ''), local_name)";

const BONUS = ['life', 'mana', 'stamina', 'str', 'int', 'dex', 'will', 'luck'].map(s => `bonus_${s}`);
// Skills whose rates the module's rates.js reads from the rank text and variables.
export const RATE_SKILLS = [20002, 20012, 20017, 20019, 21002, 21016, 22001, 22011, 24001, 24101, 24102, 24201, 24202,
    24301, 24302, 27012, 30016, 30017, 30018, 30019, 30101, 30102, 30201, 30202, 30302, 30453, 35004, 35008, 35010,
    35014, 35022, 53001, 53101, 53103, 53106, 54101, 54102, 54103, 54104, 54105, 54106, 54303, 54304, 54305, 54306,
    54307, 59009, 59023, 59024, 59025, 59026, 59028, 59040, 59041, 59042, 59047, 59060, 59061, 59062, 59063, 59064,
    59101, 59102, 59103, 59104, 59105, 59106, 59121, 59122, 59123, 59124, 59140, 59142, 59143, 59144, 59145, 59161,
    59162, 59163, 59164, 59165, 59180, 59181, 59182, 59185, 59186, 59187];
// Passive skills whose stat the module's bonuses.js reads from the rank text.
export const PASSIVE_SKILLS = [20001, 23002, 23018, 23019, 23060, 23061, 27209, 27211, 54302, 58003, 59023];
// Skills whose damage the module's attack.js names as a source of the weapon damage.
export const WEAPON_SKILLS = [21001, 23002, 54302];
// Critical Hit: var1 is the damage a critical adds, in percent.
export const CRITICAL_SKILLS = [23003];
// Stardust support effects 1 to 5: the module's stardust.js shows their rank text.
export const STARDUST_SKILLS = [58100, 58101, 58102, 58103, 58104];
const VAR_COLUMNS = [1, 2, 3, 4, 5, 8, 9].map(n => `var${n}`);
const among = ids => `skill_id IN (${ids.join(', ')})`;
const HAS_VARS = among([...RATE_SKILLS, ...WEAPON_SKILLS, ...CRITICAL_SKILLS]);
const HAS_TEXT = among([...RATE_SKILLS, ...PASSIVE_SKILLS, ...STARDUST_SKILLS]);
// Race rows stay even when all zero: without one the module falls back to the base row.
const SKILL_RANK_SQL = `SELECT skill_id, race, skill_level, ${BONUS.join(', ')},
    CASE WHEN ${HAS_TEXT} THEN effect_description END AS effect_description,
    ${VAR_COLUMNS.map(c => `CASE WHEN ${HAS_VARS} THEN ${c} END AS ${c}`).join(', ')}
  FROM skill_rank
  WHERE ${BONUS.map(c => `${c} <> 0`).join(' OR ')} OR race <> 'base' OR ${HAS_TEXT} OR ${HAS_VARS}`;

/** No columns and no sql = every upstream column except the dropped ones. */
export const GEAR_TABLES = [
    { name: 'gear_item_name', sql: GEAR_ITEM_NAME_SQL },
    { name: 'optionset', sql: `SELECT optionset_id, ${ENCHANT_NAME_SQL} AS local_name, description, option_list, level FROM optionset` },
    { name: 'title', columns: ['title_id', 'local_name', 'effect'] },
    { name: 'metalware_ability', columns: ['ability_id', 'name', 'ability_code', 'initial_value',
        'value_per_level', 'base_max_level', 'standard', 'is_float', 'sub_desc'] },
    { name: 'metalware_realview' },
    { name: 'character_condition', columns: ['condition_id', 'local_name', 'description'] },
    { name: 'skill', columns: ['skill_id', 'local_name'] },
    { name: 'skill_rank', sql: SKILL_RANK_SQL },
    ...['talent', 'talent_title', 'talent_level_bonus', 'talent_grandmaster_bonus',
        'arcana', 'arcana_level', 'arcana_class_level', 'arcana_class_level_bonus',
        'arcana_awakening_level', 'arcana_awakening_bonus', 'set_element', 'item_set_element',
        'erg_weapon_ability', 'erg_weapon_set', 'echostone_ability',
        'ogham_script', 'ogham_ability', 'ogham_combination', 'ego_ability'].map(name => ({ name })),
    { name: 'magic_circle_ability', columns: ['ability_id', 'skill_id', 'ability_code', 'description'] },
    { name: 'farm_facility', columns: ['facility_id', 'kit_item_id', 'additional_bonus_id', 'additional_bonus_raw',
        'local_name', 'description'] },
    { name: 'farm_set_bonus', columns: ['set_bonus_id', 'local_name', 'set_effect'] },
];

const DROPPED = /_key$|^(source_it|feature|locale)$/;

function selectAll(src, name) {
    const cols = src.prepare(`PRAGMA table_info(${name})`).all().map(c => c.name);
    if (cols.length === 0) throw new Error(`upstream table '${name}' is missing`);
    return cols.filter(c => !DROPPED.test(c));
}

/** src, dst: better-sqlite3 databases. Throws on a missing upstream table or column. */
export function writeGearTables(src, dst) {
    for (const { name, columns, sql } of GEAR_TABLES) {
        const stmt = src.prepare(sql ?? `SELECT ${(columns ?? selectAll(src, name)).join(', ')} FROM ${name}`);
        // Computed columns have no declared type, so they are created untyped.
        const cols = stmt.columns();
        dst.exec(`CREATE TABLE gd_${name} (${cols.map(c => `${c.name} ${c.type ?? ''}`).join(', ')})`);
        const insert = dst.prepare(`INSERT INTO gd_${name} VALUES (${cols.map(() => '?').join(', ')})`);
        const rows = stmt.raw().all();
        dst.transaction(() => {
            for (const r of rows) insert.run(r);
        })();
        console.log(`[build-data] wrote ${rows.length} gd_${name} rows.`);
    }
}
