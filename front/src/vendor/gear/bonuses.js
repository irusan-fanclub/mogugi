// Sources that need the gamedata tables. Each returns rows to list, with `effects` for the stat columns.
import { RELICS } from './relics.js';
import { armourKind } from './armour-kind.js';
import { characterBase } from './base.js';
import { CONDITION_KEYS, ITEM_KEYS, SET_ROLLS } from './keys.js';
import { parseMeta } from './meta.js';
import { parseParams, paramToStat, LABEL } from './effects.js';
import { ALCHEMY, PARAM, readLines, sumEffects } from './sources.js';
import { ewecaPart, raceOf } from './info.js';
import { bowKind, weaponKind } from './weapon-kind.js';

const list = (v) => (Array.isArray(v) ? v : []);
const same = (stats, value) => stats.map((stat) => ({ stat, value }));
const round = (v) => Math.round(v * 1000) / 1000;
const split = (effects) => ({ effects: effects.filter((e) => e.stat), unmapped: effects.filter((e) => e.raw).map((e) => e.raw) });

// Only reforges have these: the damage of the weapon itself.
const REFORGE = { mwattackmin: 'attackMin', mwattackmax: 'attackMax' };

const statOfCode = (code) => REFORGE[code.toLowerCase()] ?? paramToStat(code);
const SKILL_VAR = 155;
// Effects of old reforges and echo stones without a stat column.
const NO_COLUMN = {
  93: 'stompdefence', 176: 'marionette_smash_damage', 177: 'marionette_damage_min', 178: 'marionette_damage_max', 194: 'dualgun_attack_min', 195: 'dualgun_attack_max',
};

/**
 * Value of an ability row at a level, in the unit shown in game.
 * metalware_realview keeps the unit in local_name and the name, with the step in brackets, in description.
 */
function abilityLine(row, level) {
  const value = round((row.initial_value + row.value_per_level * (level - 1)) * (row.standard ?? 1));
  const code = (row.ability_code ?? '').replace(/\s/g, '').replace(/^skillvar/i, 'SkillVar');
  const stat = statOfCode(code);
  return { level, name: row.name ?? row.description?.replace(/\s*\([^()]*\)\s*$/, '') ?? null, code, value, unit: /^\s*(%|cm|m|秒|度)/.exec(row.sub_desc ?? row.local_name ?? '')?.[1] ?? '', effects: stat ? [{ stat, value }] : [] };
}

/** Old reforges and echo stone awakenings name the effect itself: { code, level, skill, var }. */
function effectLine({ code, level, skill, var: variable }, data) {
  const ability = code === SKILL_VAR ? `SkillVar${variable}:${skill}` : NO_COLUMN[code];
  const row = ability ? data.step(ability) : data.stepOfStat(PARAM[code]?.[0]);
  return row ? abilityLine(row, level) : { level, name: null, code: ability ?? null, value: null, effects: [] };
}

/** Reforge lines of an item. value is null when the line is not in the tables. */
export function metalwareList(item, data) {
  return list(item.metalware).map((line) => {
    const { id, level } = line;
    if (!id && line.code) return { id, ...effectLine(line, data) };
    const row = data.metalware[id];
    return row ? { id, ...abilityLine(row, level) } : { id, level, name: null, code: null, value: null, effects: [] };
  });
}

/** Artisan upgrades. where: { pocket, unmet } for conditions the code cannot tell. */
export function artisanEffects(item, gear, { pocket = '', unmet } = {}) {
  return readLines(item.artisanEffects, { name: `${pocket}:artisan`, gear, unmet });
}

/** Effects other upgrades and holy fire put on an item. From the records of items only, not checked against the stat window. */
export function upgradeEffects(item, gear, { pocket = '', unmet } = {}) {
  const [up, fire] = [['upgrade', item.upgradeEffects], ['fire', item.fireEffects]].map(([name, lines]) => readLines(lines, { name: `${pocket}:${name}`, gear, unmet }));
  return Object.fromEntries(Object.keys(up).map((key) => [key, [...up[key], ...fire[key]]]));
}

// What base_var1 raises, by weapon set: lines 0 to 17 of ergenhance.txt are sets 1 to 18. 4 is the attack of the puppet.
// The text of 19 and 20 is not known. Attack is checked against one gun, magic and alchemy are not.
const ERG_STATS = { 8: ['magicAttack'], 9: ['magicAttack'], 10: ALCHEMY };
for (const set of [1, 2, 3, 5, 6, 7, 11, 12, 13, 14, 15, 16, 17, 18]) ERG_STATS[set] = ['attackMin', 'attackMax'];

/** Basic effect of the (not dark) erg of a weapon, or null: { level, effects, unmapped }.
 * lacks: the stats it raises by a number the tables do not have; that line is in unmapped. */
export function ergEffects(item, data) {
  const meta = parseMeta(item.metadata, ITEM_KEYS);
  const set = Number(meta.IMEWSI);
  const level = Number(meta.IMEEL);
  const value = data.erg({ dark: false, type: Number(meta.IMEET), level, weaponSet: set })?.base_var1;
  if (!set || !level) return null;
  const stats = ERG_STATS[set];
  if (stats && Number.isFinite(value)) return { level, effects: same(stats, value), unmapped: [] };
  return { level, effects: [], unmapped: value === 0 ? [] : [{ set, value }], ...(stats && { lacks: stats }) };
}

/** Codes from before 2026-12-23 have 254 where the packet keeps the real code, over 253, in another place: how many such lines. */
export const unreadBless = (item) => list(item.blessEffects).filter((l) => l.code === 254).length;

/** Param codes of holy water that give points of a set, and the set: SetSetItemEffectOnEquip of the optionsets 72089 to 72103. */
const HOLY_SETS = { __proto__: null, 108: 9, 266: 14, 267: 15, 268: 17, 269: 18, 270: 19, 271: 20, 272: 194, 273: 21, 274: 29, 275: 11, 276: 120, 277: 13, 278: 16, 279: 12 };

/** [{ id, points }] by set. */
export const holyPoints = (item) => list(item.blessEffects).filter((l) => HOLY_SETS[l.code]).map((l) => ({ id: HOLY_SETS[l.code], points: l.value }));

/** { effects, unmapped } of the holy water; the points it gives to sets are in neither, see holyPoints(). */
export function blessEffects(item) {
  const effects = [];
  const unmapped = [];
  for (const line of list(item.blessEffects)) {
    if (PARAM[line.code]) effects.push(...same(PARAM[line.code], line.value));
    else if (!HOLY_SETS[line.code]) unmapped.push(line);
  }
  return { effects, unmapped };
}

function setStats(name) {
  if (/^criticaldamageup(_sp)?$/i.test(name)) return same(['critDamage'], 7);
  if (/^magicattackplus_sp$/i.test(name)) return same(['magicAttack'], 15);
  const m = /^(maxdamageplus|magicattackplus|all_alchemy_damage)_(\d+)$/i.exec(name);
  if (!m) return [];
  return same({ maxdamageplus: ['attackMax'], magicattackplus: ['magicAttack'], all_alchemy_damage: ALCHEMY }[m[1].toLowerCase()], Number(m[2]));
}

/** Set elements of the worn items. points null = one item's roll is unknown, so it is not counted. */
export function setList(items, data) {
  const sets = new Map();
  const holy = new Map();
  for (const item of items) {
    const meta = parseMeta(item.metadata, ITEM_KEYS);
    for (const r of data.itemSets.get(item.id) ?? []) {
      const rolled = r.points_min === r.points_max ? r.points_min : Number(meta[`SI_${SET_ROLLS[r.element_name.toLowerCase()]}`] ?? NaN);
      const points = rolled + (Number(meta[`IMSIUV${r.set_element_id}`]) || 0);
      sets.set(r.set_element_id, (sets.get(r.set_element_id) ?? 0) + points);
    }
    if (item.relicEffects?.length && !meta.IMROM) continue; // a relic that is off
    for (const { id, points } of holyPoints(item)) {
      sets.set(id, (sets.get(id) ?? 0) + points);
      holy.set(id, (holy.get(id) ?? 0) + points);
    }
  }
  const rows = [...sets].map(([id, points]) => {
    const e = data.setElements[id] ?? {};
    return {
      id, name: e.local_name ?? null, description: e.description ?? null, points: Number.isNaN(points) ? null : points, holy: holy.get(id) ?? 0,
      need: e.threshold_points ?? null, active: points >= e.threshold_points, condition: e.condition_id, effects: setStats(e.name ?? ''),
    };
  });
  // Sizes of one bonus share a condition, and the game applies only the largest.
  const best = new Map();
  for (const r of rows) {
    const size = r.effects[0]?.value;
    if (r.active && size && !(best.get(r.condition)?.effects[0].value >= size)) best.set(r.condition, r);
  }
  for (const r of rows) if (r.active && r.effects.length && best.get(r.condition) !== r) r.active = false;
  return rows.map(({ condition, ...r }) => r);
}

// Black gives its number to each of the three: it closes the gap of life, mana and stamina of one character.
const STONE_STAT = [['str'], ['int'], ['dex'], ['will'], ['life', 'mana', 'stamina']];

/** 0 red, 1 blue, 2 yellow, 3 silver, 4 black, by the item id: 53934 to 53938 and 3610000 to 3610009. */
export const stoneColour = (id) => (id >= 53934 && id <= 53938 ? id - 53934 : (id - 3610000) % 5);

/** Echo stones. Innate values are the server's `condition` part: pass them there, not as a plain source. */
export function echoList(gear, data) {
  return list(gear.items).filter((e) => e.pocket >= 62 && e.pocket <= 64).map(({ pocket, item }) => {
    const meta = parseMeta(item.metadata, ITEM_KEYS);
    const colour = stoneColour(item.id);
    const innate = 1 + String(meta.MIESUI ?? '').split(',').reduce((n, v) => n + (Number(v) || 0), 0);
    return {
      pocket, itemId: item.id, colour, level: Number(meta.MIESBG) || null, innate, effects: same(STONE_STAT[colour] ?? [], innate),
      awakening: list(item.awakening).map((line) => effectLine(line, data)),
    };
  });
}

export function titleEffects(titleId, data, classId) {
  const title = data.titles[titleId];
  return title ? { name: title.local_name, ...split(parseParams(title.effect, { classId })) } : null;
}

export function oghamList(gear, data) {
  return list(gear.ogham).map(({ kind, level, slot, options }) => {
    const abilities = list(options).map((id) => data.oghamAbility[id] ?? { ogham_ability_id: id });
    return {
      slot, kind, level, name: data.oghamScript[kind]?.short_name ?? null,
      abilities,
      // "[*100]" is the factor from the stored value to the shown one.
      lines: abilities.map((a) => (a.description
        ? a.description.replace(/\[\*([\d.]+)\]/, (_, k) => round(a.value * Number(k))).trim() : `#${a.ogham_ability_id}`)),
      effects: abilities.flatMap((a) => (paramToStat(a.ability_code) ? [{ stat: paramToStat(a.ability_code), value: a.value }] : [])),
    };
  });
}

/** The first three runes form a combination; its strength is the sum of their levels. Six characters: none fits with runes 1, 3 and 5. */
export function oghamCombo(gear, data) {
  const runes = [1, 2, 3].map((slot) => list(gear.ogham).find((o) => o.slot === slot));
  if (runes.some((r) => !r)) return null;
  const points = runes.reduce((n, r) => n + r.level, 0);
  return data.oghamCombos.find((c) => c.class_id === gear.profile?.multiClass?.currentClassId
    && [c.frame1_id, c.frame3_id, c.frame5_id].every((id, i) => id === runes[i].kind) && c.rarity_point === points) ?? null;
}

/** Option of a relic: relic_of_murias, share per level, skill, variable, unit of the shown number. */
function relicOption(data, id) {
  const option = data.optionsets[id];
  const m = /relic_of_murias\s*,\s*([\d.]+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([\d.]+)/.exec(option?.option_list ?? '');
  return { option, skillId: m ? Number(m[2]) : null, variable: m ? Number(m[3]) : null, unit: m ? Number(m[4]) : null, step: m ? Number(m[1]) * Number(m[4]) : null };
}

/**
 * The number shown in game. The code has that of the packet, a whole number: the same for a share, milliseconds for seconds (two codes: 1500 is 1.5 s).
 * The three with unit 1 (73013, 73015, 73018) are shown with a fraction, and no code tells how they are held: null.
 */
const relicValue = (raw, unit) => (raw === null || unit === 1 ? null : unit === 0.001 ? raw / 1000 : raw);

/** The code has the number only, not the level. In all 30 options the limit in the text is 10 steps, so a number is one level; anything else gives null. */
function relicLevel(value, step) {
  const level = value / step;
  const whole = Math.round(level);
  return value !== null && step && Math.abs(level - whole) < 1e-6 && whole >= 1 && whole <= 10 ? whole : null;
}

/** Relics with an arcana skill bonus; value is the number shown in game. enabled: enchants on it only work with such an option. */
export function relicList(gear, data) {
  return list(gear.items).filter((e) => e.pocket >= 32 && e.pocket <= 35).map(({ pocket, item }) => {
    const optionId = Number(parseMeta(item.metadata, ITEM_KEYS).IMROM) || null;
    const { option, skillId, variable, unit, step } = relicOption(data, optionId);
    const value = relicValue(list(item.relicEffects)[0]?.value ?? null, unit);
    return {
      pocket, itemId: item.id, name: option?.local_name ?? data.names[item.id] ?? null,
      enabled: optionId !== null, optionId,
      text: option ? String(option.description ?? '').replace('{0}', value ?? '?') : null,
      skillId, variable, value, level: relicLevel(value, step),
    };
  });
}

/** { level, bonus, arcanaDamage in % } of the awakening of the current arcana, or null. bonus.arcana_skill_bonus_damage is in 0.1%: level 23 has 23, the window says 2.3%. */
export function awakening(gear, data) {
  const { classes = [], currentClassId } = gear.profile?.multiClass ?? {};
  const level = data.awakeningLevel(classes.find((c) => c.classId === currentClassId)?.awakeningExp);
  const bonus = data.awakeningBonus(currentClassId, level);
  return bonus && { level, bonus, arcanaDamage: (bonus.arcana_skill_bonus_damage ?? 0) / 10 };
}

/** The three relics of the current arcana: { skillId, name, level }; 0 when not worn, null when it cannot be told. */
export function arcanaRelics(gear, data) {
  const id = gear.profile?.multiClass?.currentClassId;
  const worn = relicList(gear, data);
  return (Object.hasOwn(RELICS, id) ? RELICS[id] : []).map((optionId) => {
    const { skillId } = relicOption(data, optionId);
    const mine = worn.find((r) => r.optionId === optionId);
    return { skillId, name: data.skills[skillId]?.local_name ?? `#${optionId}`, level: mine ? mine.level : Array.isArray(gear.items) ? 0 : null };
  });
}

const EGO_TARGET = [
  [/^武器攻擊力|的武器攻擊力/, ['attackMax', 'attackMin']],
  [/^武器魔法攻擊力/, ['magicAttack']],
  [/^4大屬性鍊金術傷害值/, ALCHEMY],
  [/^武器暴擊傷害/, ['critDamage']],
];

function egoEffects(ability, level, base) {
  const text = ability.description ?? '';
  const stats = EGO_TARGET.find(([re]) => re.test(text))?.[1];
  if (!stats || !ability.perLevel) return [];
  const most = ability.perLevel * level;
  // "a share of the master's base stat, at most N"
  const share = /主人(.{2,3}?)\(基本\)的?\[([\d.]+)%\]/.exec(text);
  if (!share) return same(stats, most);
  const own = base[LABEL[share[1]]];
  return Number.isFinite(own) ? same(stats, Math.min(Math.floor((own * Number(share[2])) / 100), most)) : [];
}

/** Abilities of each ego weapon in the code. */
export function egoList(gear, data, baseMode) {
  const base = characterBase(gear, data, baseMode);
  return list(gear.egoWeapons).map(({ pocket, type, options }) => {
    const rows = String(options ?? '').split(',').filter(Boolean).map((pair) => {
      const [id, level] = pair.split(':').map(Number);
      const a = data.ego(type, id);
      return { id, level, name: a?.name ?? null, description: a?.description ?? null, max: a?.max ?? null, effects: a ? egoEffects(a, level, base) : [] };
    });
    return { pocket, type, rows, effects: rows.flatMap((r) => r.effects) };
  });
}

/** Every talent counts at once, each at the level of its highest owned title. */
export function talentList(gear, data) {
  const levels = new Map();
  for (const id of list(gear.profile?.talent?.ownedTitleIds)) {
    const t = data.talentTitle[id];
    if (t) levels.set(t.talent, Math.max(levels.get(t.talent) ?? 0, t.level));
  }
  const race = raceOf(gear);
  return [...levels].sort((a, b) => a[0] - b[0]).map(([talent, level]) => ({
    talent, name: data.talents[talent]?.local_name ?? null, level, ...split(data.talentBonus(talent, level, race)),
  }));
}

/** The bonus of the current grandmaster talent, or null when there is none. */
export function grandmaster(gear, data) {
  const id = gear.profile?.talent?.grandmasterTalentId;
  const bonus = data.grandmasterBonus(id);
  return bonus.length ? { talent: id, name: data.talents[id]?.local_name ?? null, ...split(bonus) } : null;
}

// Skills whose text of the current rank gives a stat outright, some only with the right body armour.
const BASIC = { defense: /基本防禦\s*\+\s*([\d.]+)/ };
const MANA = { mana: /最大魔法值\s*\+\s*([\d.]+)/ };
const raised = (name) => new RegExp(`(?:^|\\n|\\\\n)${name}\\s*([\\d.]+)\\s*增加`);
const GUARD = { defense: raised('防禦'), protection: raised('保護'), magicDefense: raised('魔法防禦'), magicProtection: raised('魔法保護') };
const PASSIVE = [
  { id: 20001, gives: BASIC }, { id: 59023, gives: BASIC }, { id: 23002, gives: { life: /生命值\s*\+\s*([\d.]+)/ } },
  { id: 27209, gives: MANA }, { id: 27211, gives: MANA }, { id: 58003, gives: GUARD },
  // Two characters: the attack is in the server sum. The attack of the dual gun mastery is already in panel.parts.weaponAttack.
  { id: 23060, gives: { attackMin: /遠距離攻擊最小傷害值?增加\s*([\d.]+)/, attackMax: /遠距離攻擊最大傷害值?增加\s*([\d.]+)/ }, weapon: 'bow' },
  { id: 23061, gives: { attackMin: /遠距離攻擊最小傷害值?增加\s*([\d.]+)/, attackMax: /遠距離攻擊最大傷害值?增加\s*([\d.]+)/, critRate: /暴擊率?\s*\+\s*([\d.]+)/ }, weapon: 'crossbow' },
  { id: 54302, gives: { critRate: /暴擊率\s*\+\s*([\d.]+)/ }, weapon: 'dualGun' },
  { id: 23019, gives: GUARD, armour: 'light' }, { id: 23018, gives: GUARD, armour: 'heavy' },
];

/** Heavy armour takes a share of the dexterity from base, talents and eweca. Inferred from one giant, exact there. */
function dexterityLost(text, gear, data, baseMode) {
  const share = Number(/敏捷\s*([\d.]+)\s*%\s*減少/.exec(text)?.[1]);
  const base = characterBase(gear, data, baseMode).dex;
  if (!share || !Number.isFinite(base)) return [];
  const talents = talentList(gear, data).flatMap((t) => t.effects).filter((e) => e.stat === 'dex').reduce((sum, e) => sum + e.value, 0);
  return [{ stat: 'dex', value: -round((base + talents + (ewecaPart(gear).dex ?? 0)) * share / 100) }];
}

/** weaponId: the weapon in the main hand. */
export function passiveList(gear, data, weaponId, baseMode) {
  const body = (Array.isArray(gear.items) ? gear.items : []).find((i) => i?.pocket === 5);
  const worn = armourKind(body?.item?.id);
  const held = bowKind(weaponId) ?? weaponKind(weaponId);
  return PASSIVE.flatMap(({ id, gives, armour, weapon }) => {
    const level = gear.skillRanks?.[id];
    if (!level || (armour && armour !== worn) || (weapon && weapon !== held)) return [];
    const text = data.rank(id, level, raceOf(gear))?.effect_description ?? '';
    const effects = Object.entries(gives).map(([stat, pattern]) => ({ stat, value: Number(pattern.exec(text)?.[1]) })).filter((e) => e.value);
    if (armour) effects.push(...dexterityLost(text, gear, data, baseMode));
    return effects.length ? [{ id, level, name: data.skills[id]?.local_name ?? `#${id}`, effects }] : [];
  });
}

const RARITY_STAT = { 4: 'life', 8: 'mana', 9: 'stamina' };

/** Rarity of worn gear (the IMRBT and IMRBV keys) raises the character base by a percentage. */
export function rarityEffects(worn, base) {
  const percent = {};
  for (const { item } of worn) {
    const meta = parseMeta(item.metadata, ITEM_KEYS);
    const stat = RARITY_STAT[meta.IMRBT];
    if (stat && Number.isFinite(Number(meta.IMRBV))) percent[stat] = (percent[stat] ?? 0) + Number(meta.IMRBV);
  }
  return Object.entries(percent).filter(([stat]) => Number.isFinite(base?.[stat])).map(([stat, p]) => ({ stat, value: base[stat] * round(p) / 100, percent: round(p) }));
}

// The numbers of the event condition (several events use the same one): key = ID of StatInfo in EventBuffInfo.xml (tw v171; the coordinator read the same
// in data_01830.it), value = what it gives. Keys from 23 on are drops and experience.
const FIVE = ['str', 'int', 'dex', 'will', 'luck'];
const MEDAL_STATS = {
  1: ['str'], 2: ['int'], 3: ['dex'], 4: ['will'], 5: ['luck'], 6: FIVE, 7: ['life'], 8: ['mana'], 9: ['stamina'], 10: ['life', 'mana', 'stamina'],
  11: ['extraDamage'], 15: ['attackMax'], 16: ['magicAttack'], 17: ['alchemyFire', 'alchemyWater', 'alchemyWind', 'alchemyEarth'], 18: ['critRate'],
  19: ['defense'], 20: ['protection'], 21: ['magicDefense'], 22: ['magicProtection'],
};
const MEDAL_OTHERS = [12, 13, 14]; // music effect and duration, speed
const EVENT_MEDAL = 1175;
export const BATTLE_SERVICE = 747; // bonusdmg="1" in CharacterCondition.xml

/**
 * What conditions on the character give. Only the two that no other source holds: 324 and 388 are set effects,
 * 629 comes from titles, and those are counted there.
 * finalDamage: % by which the row multiplies the finished damage. The client does that apart from the extra damage (iruneko bonus-damage.md).
 */
export function conditionList(gear, data) {
  const at = (id) => list(gear.conditions).find((c) => c?.id === id);
  const name = (id) => data.conditions?.[id]?.local_name ?? null;
  const rows = [];
  const medal = at(EVENT_MEDAL);
  if (medal) {
    const given = Object.entries(parseMeta(medal.params, CONDITION_KEYS[EVENT_MEDAL])).filter(([, v]) => Number(v)).map(([k, v]) => [Number(k), Number(v)]);
    const effects = sumEffects(given.flatMap(([key, value]) => (MEDAL_STATS[key] ?? []).map((stat) => ({ stat, value }))));
    const unmapped = given.filter(([key]) => MEDAL_OTHERS.includes(key)).map(([key, value]) => `${key}:${value}`);
    if (Object.keys(effects).length || unmapped.length) rows.push({ label: '活動期間', name: name(EVENT_MEDAL), effects: Object.entries(effects).map(([stat, value]) => ({ stat, value })), unmapped });
  }
  if (at(BATTLE_SERVICE)) rows.push({ label: '商城服務', name: name(BATTLE_SERVICE) ?? '優質戰鬥服務', effects: [], unmapped: [], finalDamage: 1 });
  return rows;
}
