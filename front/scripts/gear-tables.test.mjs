// gear-tables.test.mjs — writeGearTables() against small in-memory sqlite files.
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import { TABLES } from '../src/vendor/gear/data.js';
import { GEAR_TABLES, PASSIVE_SKILLS, RATE_SKILLS, writeGearTables } from './gear-tables.mjs';

const BONUS = ['life', 'mana', 'stamina', 'str', 'int', 'dex', 'will', 'luck'].map(s => `bonus_${s}`);
const VARS = [1, 2, 3, 4, 5, 8, 9].map(n => `var${n}`);
// Columns of the upstream tables the list or the queries name; the rest only need to exist.
const COLUMNS = {
    skill: ['skill_id', 'local_name', 'english_name'],
    skill_rank: ['skill_id', 'race', 'skill_level', 'effect_description', ...VARS, ...BONUS],
    metalware_ability: ['ability_id', 'name', 'ability_code', 'initial_value', 'value_per_level',
        'base_max_level', 'standard', 'is_float', 'sub_desc'],
    farm_facility: ['facility_id', 'local_name', 'description', 'kit_item_id', 'additional_bonus_id', 'additional_bonus_raw'],
    magic_circle_ability: ['ability_id', 'skill_id', 'ability_code', 'description', 'source_it'],
    farm_set_bonus: ['set_bonus_id', 'local_name', 'local_name_key', 'set_effect', 'source_it'],
    title: ['title_id', 'local_name', 'effect'],
    character_condition: ['condition_id', 'local_name', 'description'],
    optionset: ['optionset_id', 'local_name', 'local_name2', 'description', 'option_list', 'level'],
    item: ['item_id', 'local_name', 'description', 'category'],
};

function upstream(without) {
    const db = new Database(':memory:');
    const names = [...GEAR_TABLES.map(t => t.name).filter(n => n !== 'gear_item_name'), 'item'];
    for (const name of names) {
        if (name === without) continue;
        const cols = COLUMNS[name] ?? ['id', 'local_name', 'local_name_key', 'source_it', 'feature', 'locale'];
        db.exec(`CREATE TABLE ${name} (${cols.join(', ')})`);
    }
    return db;
}

function insert(db, table, row) {
    const cols = Object.keys(row);
    db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
        .run(...Object.values(row));
}

function write(src) {
    const dst = new Database(':memory:');
    writeGearTables(src, dst);
    return dst;
}

const columnsOf = (db, table) => db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);

describe('writeGearTables', () => {
    it('names an enchant by its second name, or the first when that is empty', () => {
        const src = upstream();
        insert(src, 'optionset', { optionset_id: 1, local_name: '心靈的', local_name2: '精神的' });
        insert(src, 'optionset', { optionset_id: 2, local_name: '生命', local_name2: '' });
        insert(src, 'optionset', { optionset_id: 3, local_name: '魔法', local_name2: null });
        expect(write(src).prepare('SELECT local_name FROM gd_optionset ORDER BY optionset_id').pluck().all())
            .toEqual(['精神的', '生命', '魔法']);
    });

    it('writes one gd_ table per entry', () => {
        const dst = write(upstream());
        const tables = dst.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").pluck().all();
        expect(GEAR_TABLES.map(t => t.name).sort()).toEqual([...TABLES].sort());
        expect(tables.sort()).toEqual(GEAR_TABLES.map(t => `gd_${t.name}`).sort());
    });

    it('drops the key, source, feature and locale columns by default', () => {
        const src = upstream();
        insert(src, 'talent', { id: 1, local_name: 'a', local_name_key: 'k', source_it: 's' });
        const dst = write(src);
        expect(columnsOf(dst, 'gd_talent')).toEqual(['id', 'local_name']);
        expect(dst.prepare('SELECT * FROM gd_talent').all()).toEqual([{ id: 1, local_name: 'a' }]);
    });

    it('takes only the listed columns of a large table', () => {
        const dst = write(upstream());
        expect(columnsOf(dst, 'gd_skill')).toEqual(['skill_id', 'local_name']);
        expect(columnsOf(dst, 'gd_title')).toEqual(['title_id', 'local_name', 'effect']);
    });

    it('ships what the farm rules of the module read', () => {
        const dst = write(upstream());
        expect(columnsOf(dst, 'gd_farm_facility'))
            .toEqual(['facility_id', 'kit_item_id', 'additional_bonus_id', 'additional_bonus_raw', 'local_name', 'description']);
        expect(columnsOf(dst, 'gd_farm_set_bonus')).toEqual(['set_bonus_id', 'local_name', 'set_effect']);
    });

    it('ships what the condition and enchant rules of the module read', () => {
        const dst = write(upstream());
        expect(columnsOf(dst, 'gd_character_condition')).toEqual(['condition_id', 'local_name', 'description']);
        expect(columnsOf(dst, 'gd_optionset'))
            .toEqual(['optionset_id', 'local_name', 'description', 'option_list', 'level']);
    });

    it('copies the farm rows with their values and types', () => {
        const src = upstream();
        src.exec(`DROP TABLE farm_facility;
            CREATE TABLE farm_facility (facility_id INTEGER, local_name TEXT, description TEXT,
                kit_item_id INTEGER, additional_bonus_id INTEGER, additional_bonus_raw TEXT);
            DROP TABLE farm_set_bonus;
            CREATE TABLE farm_set_bonus (set_bonus_id INTEGER, local_name TEXT, local_name_key TEXT,
                set_effect TEXT, source_it TEXT);`);
        const house = { facility_id: 602, local_name: '示範寵物小屋', description: '休息中效果\n - 生命值 +10, 力量 +5',
            kit_item_id: 54000, additional_bonus_id: null, additional_bonus_raw: null };
        const goddess = { facility_id: 693, local_name: '示範女神像', description: '[力量 +3]',
            kit_item_id: 54001, additional_bonus_id: 7, additional_bonus_raw: 'ex7' };
        insert(src, 'farm_facility', house);
        insert(src, 'farm_facility', goddess);
        const set = { set_bonus_id: 1, local_name: '示範組合', set_effect: '<SetBonus SetFacility="602,693"/>' };
        insert(src, 'farm_set_bonus', { ...set, local_name_key: 'k', source_it: 's' });
        const dst = write(src);
        expect(dst.prepare('SELECT * FROM gd_farm_facility ORDER BY facility_id').all()).toEqual([house, goddess]);
        expect(dst.prepare('SELECT * FROM gd_farm_set_bonus').all()).toEqual([set]);
        const types = table => dst.prepare(`PRAGMA table_info(${table})`).all().map(c => c.type);
        expect(types('gd_farm_facility')).toEqual(['INTEGER', 'INTEGER', 'INTEGER', 'TEXT', 'TEXT', 'TEXT']);
        expect(types('gd_farm_set_bonus')).toEqual(['INTEGER', 'TEXT', 'TEXT']);
    });

    it('keeps skill ranks that have a bonus, override a base one or carry a skill rate', () => {
        const src = upstream();
        const zero = Object.fromEntries(BONUS.map(c => [c, 0]));
        const rank = (skill_id, race, extra) => insert(src, 'skill_rank',
            { ...zero, skill_id, race, skill_level: 1, effect_description: '5%', var2: 0.05, ...extra });
        rank(1, 'base');
        rank(2, 'base', { bonus_str: 3 });
        rank(2, 'elf');
        rank(3, 'base', { bonus_str: null, bonus_luck: -1 });
        rank(54303, 'base');
        const rows = write(src).prepare('SELECT * FROM gd_skill_rank ORDER BY skill_id, race').all();
        expect(rows.map(r => [r.skill_id, r.race])).toEqual([[2, 'base'], [2, 'elf'], [3, 'base'], [54303, 'base']]);
        expect(rows[0]).toMatchObject({ bonus_str: 3, effect_description: null, var2: null });
        expect(rows[3]).toMatchObject({ effect_description: '5%', var2: 0.05 });
    });

    it('ships the text of a passive skill rank, but not its variables', () => {
        const src = upstream();
        const zero = Object.fromEntries(BONUS.map(c => [c, 0]));
        insert(src, 'skill_rank',
            { ...zero, skill_id: 23018, race: 'base', skill_level: 1, effect_description: '+5', var2: 0.05 });
        expect(write(src).prepare('SELECT * FROM gd_skill_rank').all())
            .toMatchObject([{ skill_id: 23018, effect_description: '+5', var2: null }]);
    });

    it('ships the variables of a skill that gives weapon damage, at every rank', () => {
        const src = upstream();
        const zero = Object.fromEntries(BONUS.map(c => [c, 0]));
        insert(src, 'skill_rank', { ...zero, skill_id: 21001, race: 'base', skill_level: 1, effect_description: '+5', var1: 1, var2: 2 });
        expect(write(src).prepare('SELECT * FROM gd_skill_rank').all())
            .toMatchObject([{ skill_id: 21001, effect_description: null, var1: 1, var2: 2 }]);
    });

    it('derives gear_item_name from equipment, totems and farm kits', () => {
        const src = upstream();
        const item = (item_id, local_name, category) =>
            insert(src, 'item', { item_id, local_name, category, description: 'd' });
        item(1, 'sword', '/equip/weapon/');
        item(2, 'potion', '/potion/');
        item(3, 'kit', '/etc/');
        item(4, '', '/equip/weapon/');
        insert(src, 'farm_facility', { facility_id: 9, kit_item_id: 3, additional_bonus_id: 1 });
        expect(write(src).prepare('SELECT * FROM gd_gear_item_name').all()).toEqual([
            { item_id: 1, local_name: 'sword', description: null },
            { item_id: 3, local_name: 'kit', description: 'd' },
        ]);
    });

    it.each(['talent', 'skill', 'skill_rank', 'item'])('fails when upstream has no %s table', name => {
        expect(() => write(upstream(name))).toThrow(name);
    });
});

// Both ways, so that a pattern that stops matching fails as well.
const sorted = ids => [...new Set(ids)].sort((a, b) => a - b);
const vendored = name => readFileSync(new URL(`../src/vendor/gear/${name}`, import.meta.url), 'utf8');

describe('RATE_SKILLS', () => {
    it('is the set of skills the vendored rates read', () => {
        // The keys of the base-rate map (item ids have seven digits) and the skill of each row of an arcana.
        const arcana = readdirSync(new URL('../src/vendor/gear/arcana/', import.meta.url)).map(f => vendored(`arcana/${f}`));
        const used = [...[vendored('rates.js'), ...arcana].join('\n').matchAll(/\b(\d{4,5}): \{|\bskill: (\d+)/g)].map(m => Number(m[1] ?? m[2]));
        expect(sorted(used)).toEqual(sorted(RATE_SKILLS));
    });
});

describe('PASSIVE_SKILLS', () => {
    it('is the set of skills of the vendored passive list', () => {
        const list = /const PASSIVE = \[([\s\S]*?)\n\];/.exec(vendored('bonuses.js'))?.[1] ?? '';
        const used = [...list.matchAll(/\bid: (\d+)/g)].map(m => Number(m[1]));
        expect(sorted(used)).toEqual(sorted(PASSIVE_SKILLS));
    });
});
