import { DAGDA } from './final-damage.js';
import { paramToStat, parseParams, parseFarmText } from './effects.js';
import { modelKind } from './farm.js';

// gamedata tables the page reads. Not item or race: they are too big for a phone.
export const TABLES = [
  'gear_item_name', 'optionset', 'title', 'metalware_ability', 'metalware_realview', 'character_condition',
  'skill', 'skill_rank', 'talent', 'talent_title', 'talent_level_bonus', 'talent_grandmaster_bonus',
  'arcana', 'arcana_level', 'arcana_class_level', 'arcana_class_level_bonus', 'arcana_awakening_level', 'arcana_awakening_bonus',
  'set_element', 'item_set_element', 'erg_weapon_ability', 'erg_weapon_set', 'echostone_ability',
  'ogham_script', 'ogham_ability', 'ogham_combination', 'ego_ability', 'magic_circle_ability', 'farm_facility', 'farm_set_bonus',
];

const RACE_MASK = { human: 1, elf: 2, giant: 4 };

const indexBy = (rows, keyOf) => new Map(rows.map((r) => [keyOf(r), r]));
// No prototype: ids come from the code, and "constructor" must find nothing.
const lookup = (entries) => Object.assign(Object.create(null), Object.fromEntries(entries));
const objectBy = (rows, key) => lookup(rows.map((r) => [r[key], r]));
const key = (...parts) => parts.join('|');

const GODDESS = 693; // its text has no star, and gives a second line only while a guard item is in use
const SET_STATS = { Strength: 'str', Intelligence: 'int', Dexterity: 'dex', Will: 'will', Luck: 'luck', Life: 'life', Mana: 'mana', Stamina: 'stamina', AttackMax: 'attackMax', MagicAttack: 'magicAttack' };

function farmSet({ set_bonus_id: id, local_name: name, set_effect: xml }) {
  const attributes = (tag) => [...tag.matchAll(/(\w+)="([^"]*)"/g)].map(([, k, v]) => [k, v]);
  const text = String(xml ?? '');
  return {
    id, name,
    facilities: (/SetFacility="([^"]*)"/.exec(text)?.[1] ?? '').split(',').map(Number),
    steps: [...text.matchAll(/<SetEffect [^>]*>/g)].map(([tag]) => ({
      count: Number(/Count="(\d+)"/.exec(tag)?.[1] ?? Infinity),
      effects: attributes(tag).filter(([k]) => k !== 'Count').map(([k, v]) => (SET_STATS[k] ? { stat: SET_STATS[k], value: Number(v) } : { raw: `${k} +${v}` })),
    })),
  };
}

/** Slot n of a pet house gives the n-th effect of its text; all 43 slots of the client file agree. */
function petSlots(text) {
  const effects = String(text ?? '').split('休息中效果')[1];
  return (effects ?? '').replace(/\\n|\n/g, ' ').replace(/^\s*-\s*/, '').split(',').map((s) => s.trim()).filter(Boolean)
    .map((line) => ({ text: line, effects: parseFarmText(`[*${line}]`) }));
}

/** tables: { [name]: rows }. A missing table makes its lookups return null (or nothing), never throw. */
export function buildGearData(tables) {
  // The published tables leave out empty columns; rows straight from the database have '' or null there.
  const empty = (v) => v === '' || v === null;
  const filled = Object.fromEntries(Object.entries(tables).map(([name, list]) => [name, (list ?? []).map((r) => (
    Object.values(r).some(empty) ? Object.fromEntries(Object.entries(r).filter(([, v]) => !empty(v))) : r))]));
  const rows = (name) => filled[name] ?? [];

  const nameRows = rows('gear_item_name').map((r) => [r.item_id, r.local_name]);
  const names = lookup(nameRows.length ? [[DAGDA.id, DAGDA.name], ...nameRows] : []);
  const farm = { facilities: {}, items: {}, kinds: {}, pets: {}, sets: rows('farm_set_bonus').map(farmSet) };
  const giving = new Set();
  for (const f of rows('farm_facility')) {
    if (f.kit_item_id) farm.facilities[f.facility_id] = f.kit_item_id;
    if (f.additional_bonus_id) giving.add(f.kit_item_id);
    const slots = petSlots(f.description);
    if (slots.length) farm.pets[f.facility_id] = { itemId: f.kit_item_id ?? null, name: f.local_name ?? null, slots };
    if (f.kit_item_id && f.additional_bonus_raw) farm.kinds[f.kit_item_id] = modelKind(f);
    if (f.facility_id === GODDESS && f.kit_item_id) farm.kinds[f.kit_item_id] = 'goddess';
  }
  for (const r of rows('gear_item_name')) {
    const effects = parseFarmText(r.description);
    if (effects.length) farm.items[r.item_id] = effects;
    else if (giving.has(r.item_id)) farm.items[r.item_id] = [{ raw: '說明沒有寫數值' }];
  }
  const goddess = rows('farm_facility').find((f) => f.facility_id === GODDESS && f.kit_item_id);
  if (goddess) farm.items[goddess.kit_item_id] = parseFarmText(`[*${/\[([^\]]*)\]/.exec(goddess.description ?? '')?.[1] ?? ''}]`);

  const talentTitle = {};
  for (const t of rows('talent_title')) {
    if (t.talent_id2 === undefined && t.talent_id1 !== undefined) {
      talentTitle[t.talent_title_id] = { talent: t.talent_id1, level: t.talent_level1 };
    }
  }

  const byRace = (map, race, ...id) => map.get(key(...id, race)) ?? map.get(key(...id, 'base')) ?? null;
  const ranks = indexBy(rows('skill_rank'), (r) => key(r.skill_id, r.skill_level, r.race));
  const classBonus = indexBy(rows('arcana_class_level_bonus'), (r) => key(r.class_id, r.level, r.race ?? 'base'));
  const awakeBonus = indexBy(rows('arcana_awakening_bonus'), (r) => key(r.class_id, r.awakening_level));
  // Both level tables hold the total exp that finishes each level, and 0 for the last one.
  const levelFinder = (name, column) => {
    const levels = [...rows(name)].sort((a, b) => a[column] - b[column]);
    return (exp) => (Number.isFinite(exp) && levels.length ? (levels.find((r) => r.exp > exp) ?? levels.at(-1))[column] : null);
  };
  // Codes differ in case and spaces between the tables.
  const plainCode = (code) => String(code ?? '').replace(/\s/g, '').toLowerCase();
  const steps = new Map();
  for (const r of [...rows('metalware_ability'), ...rows('metalware_realview')]) {
    if (r.ability_code) steps.set(plainCode(r.ability_code), { ...steps.get(plainCode(r.ability_code)), ...r });
  }
  const statSteps = new Map([...steps].flatMap(([code, r]) => (paramToStat(code) ? [[paramToStat(code), r]] : [])));
  const itemSets = new Map();
  for (const r of rows('item_set_element')) {
    if (itemSets.has(r.item_id)) itemSets.get(r.item_id).push(r); else itemSets.set(r.item_id, [r]);
  }
  const syncRows = indexBy(rows('arcana_level'), (r) => key(r.class_id, r.arcana_level));
  const ergRows = indexBy(rows('erg_weapon_ability'), (r) => key(r.is_dark, r.erg_type_id, r.erg_level, r.weapon_set_id));
  // The tables leave out a column that is empty in a row, so only a column no row has is really missing.
  const ergColumns = new Set([...ergRows.values()].flatMap(Object.keys));
  const egoRows = indexBy(rows('ego_ability'), (r) => r.ego_ability_id);

  return {
    names,
    farm,
    talentTitle,
    titles: objectBy(rows('title'), 'title_id'),
    optionsets: objectBy(rows('optionset'), 'optionset_id'),
    metalware: objectBy(rows('metalware_ability'), 'ability_id'),
    step: (code) => steps.get(plainCode(code)) ?? null,
    stepOfStat: (stat) => statSteps.get(stat) ?? null,
    conditions: objectBy(rows('character_condition'), 'condition_id'),
    skills: objectBy(rows('skill'), 'skill_id'),
    talents: objectBy(rows('talent'), 'talent_id'),
    arcana: objectBy(rows('arcana'), 'class_id'),
    echo: objectBy(rows('echostone_ability'), 'ability_id'),
    ergText: objectBy(rows('erg_weapon_set'), 'weapon_set_id'),
    oghamScript: objectBy(rows('ogham_script'), 'ogham_script_id'),
    oghamAbility: objectBy(rows('ogham_ability'), 'ogham_ability_id'),
    oghamCombos: rows('ogham_combination'),
    circles: objectBy(rows('magic_circle_ability'), 'ability_id'),
    setElements: objectBy(rows('set_element'), 'set_element_id'),
    itemSets,

    talentBonus: (talent, level, race) => rows('talent_level_bonus')
      .filter((r) => r.talent_id === talent && r.talent_level === level && r.race_mask & RACE_MASK[race])
      .flatMap((r) => parseParams(r.bonus)),
    grandmasterBonus: (talent) => rows('talent_grandmaster_bonus').filter((r) => r.talent_id === talent).flatMap((r) => parseParams(r.bonus)),
    arcanaLevel: levelFinder('arcana_class_level', 'level'),
    awakeningLevel: levelFinder('arcana_awakening_level', 'awakening_level'),
    /** The highest awakening level there is, or null. */
    awakeningMax: rows('arcana_awakening_level').reduce((n, r) => Math.max(n, r.awakening_level), 0) || null,
    awakeningBonus: (classId, level) => awakeBonus.get(key(classId, level)) ?? null,
    arcanaBonus: (classId, level, race) => byRace(classBonus, race, classId, level),
    arcanaSync: (classId, level) => syncRows.get(key(classId, level)) ?? null,
    rank: (skillId, level, race) => byRace(ranks, race, skillId, level),
    ergColumn: (name) => ergColumns.has(name),
    erg: ({ dark, type, level, weaponSet }) => ergRows.get(key(dark ? 1 : 0, type, level, weaponSet)) ?? null,
    ego(type, localId) {
      const r = egoRows.get(type * 10000 + localId);
      if (!r) return null;
      const step = /\[\*([\d.]+)/.exec(r.description ?? '');
      return { name: r.local_name, description: r.description, max: r.max_level, perLevel: step ? Number(step[1]) : null };
    },
  };
}

/** table: gamedata's table(name). Tables that fail are listed so the page can say so and retry. */
export async function loadGearData(table) {
  const results = await Promise.allSettled(TABLES.map((name) => table(name)));
  const tables = {};
  const failed = [];
  results.forEach((r, i) => { if (r.status === 'fulfilled') tables[TABLES[i]] = r.value; else failed.push(TABLES[i]); });
  return { data: buildGearData(tables), failed };
}
