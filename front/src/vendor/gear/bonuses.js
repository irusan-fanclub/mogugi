// Sources that need the gamedata tables. Each returns rows to list, with `effects` for the stat columns.
import { parseMeta } from './meta.js';
import { parseParams, paramToStat, LABEL } from './effects.js';
import { ALCHEMY, PARAM } from './sources.js';
import { raceOf } from './info.js';

const list = (v) => (Array.isArray(v) ? v : []);
const same = (stats, value) => stats.map((stat) => ({ stat, value }));
const round = (v) => Math.round(v * 1000) / 1000;
const split = (effects) => ({ effects: effects.filter((e) => e.stat), unmapped: effects.filter((e) => e.raw).map((e) => e.raw) });

// Only reforges have these: the damage of the weapon itself.
const REFORGE = { mwattackmin: 'attackMin', mwattackmax: 'attackMax' };

const statOfCode = (code) => REFORGE[code.toLowerCase()] ?? paramToStat(code);
const SKILL_VAR = 155;
const NO_COLUMN = { 93: 'stompdefence' }; // effects of old reforges without a stat column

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

export function blessEffects(item) {
  const effects = [];
  const unmapped = [];
  for (const line of list(item.blessEffects)) {
    if (PARAM[line.code]) effects.push(...same(PARAM[line.code], line.value));
    else unmapped.push(line);
  }
  return { effects, unmapped };
}

// Rolled points of a set element; iruneko itemrecord-metadata.md.
const ROLLED = {
  dodge_enhance: 'DGE', magnumshot_enhance: 'MSE', supportshot_enhance: 'SSE', healing_enhance: 'HE', mana_saving: 'MS', fast_attack: 'FA',
  stamina_saving: 'SS', all_alchemy_damage: 'AAD', attackdelay: 'AD', bombexpert: 'BE', pierce_regist_5: 'PR5', stompdefence: 'SD',
  // Matched by their ranges: 3-5, 1-3 and 2-4 points on the gaius destruction pieces.
  continuityattack_probability: 'CAP', fleetness_duration: 'FD', weaknesspierce_duration: 'WPD',
};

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
  for (const item of items) {
    const meta = parseMeta(item.metadata);
    for (const r of data.itemSets.get(item.id) ?? []) {
      const rolled = r.points_min === r.points_max ? r.points_min : Number(meta[`SI_${ROLLED[r.element_name.toLowerCase()]}`] ?? NaN);
      const points = rolled + (Number(meta[`IMSIUV${r.set_element_id}`]) || 0);
      sets.set(r.set_element_id, (sets.get(r.set_element_id) ?? 0) + points);
    }
  }
  const rows = [...sets].map(([id, points]) => {
    const e = data.setElements[id] ?? {};
    return {
      id, name: e.local_name ?? null, description: e.description ?? null, points: Number.isNaN(points) ? null : points,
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

const STONE_STAT = ['str', 'int', 'dex', 'will', null]; // black gives life, mana and stamina; the split is unknown

/** Echo stones. Innate values are the server's `condition` part: pass them there, not as a plain source. */
export function echoList(gear, data) {
  return list(gear.items).filter((e) => e.pocket >= 62 && e.pocket <= 64).map(({ pocket, item }) => {
    const meta = parseMeta(item.metadata);
    const colour = item.id >= 53934 && item.id <= 53938 ? item.id - 53934 : (item.id - 3610000) % 5;
    const innate = 1 + String(meta.MIESUI ?? '').split(',').reduce((n, v) => n + (Number(v) || 0), 0);
    const stat = STONE_STAT[colour];
    return {
      pocket, itemId: item.id, colour, level: Number(meta.MIESBG) || null, innate, effects: stat ? [{ stat, value: innate }] : [],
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

/** Relics with an arcana skill bonus; value is the percentage shown in game. enabled: enchants on it only work with such an option. */
export function relicList(gear, data) {
  return list(gear.items).filter((e) => e.pocket >= 32 && e.pocket <= 35).map(({ pocket, item }) => {
    const option = data.optionsets[parseMeta(item.metadata).IMROM];
    const value = list(item.relicEffects)[0]?.value ?? null;
    const m = /relic_of_murias\s*,\s*[\d.]+\s*,\s*(\d+)\s*,\s*(\d+)/.exec(option?.option_list ?? '');
    return {
      pocket, itemId: item.id, name: option?.local_name ?? data.names[item.id] ?? null,
      enabled: Boolean(Number(parseMeta(item.metadata).IMROM)),
      text: option ? String(option.description ?? '').replace('{0}', value ?? '?') : null,
      skillId: m ? Number(m[1]) : null, variable: m ? Number(m[2]) : null, value,
    };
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
export function egoList(gear, data) {
  const parts = gear.panel?.parts ?? {};
  const base = { ...parts.base };
  for (const k of ['str', 'int', 'dex', 'will', 'luck']) base[k] = parts[k]?.[0];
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

// Skills whose text of the current rank gives a stat outright. The windows of two characters have room for all of them.
const PASSIVE = [
  [20001, 'defense', /基本防禦\s*\+\s*([\d.]+)/], [59023, 'defense', /基本防禦\s*\+\s*([\d.]+)/],
  [23002, 'life', /生命值\s*\+\s*([\d.]+)/], [27209, 'mana', /最大魔法值\s*\+\s*([\d.]+)/], [27211, 'mana', /最大魔法值\s*\+\s*([\d.]+)/],
];

export function passiveList(gear, data) {
  return PASSIVE.flatMap(([id, stat, pattern]) => {
    const level = gear.skillRanks?.[id];
    const value = level ? Number(pattern.exec(data.rank(id, level, raceOf(gear))?.effect_description ?? '')?.[1]) : 0;
    return value ? [{ id, level, name: data.skills[id]?.local_name ?? `#${id}`, effects: [{ stat, value }] }] : [];
  });
}

const RARITY_STAT = { 4: 'life', 8: 'mana', 9: 'stamina' };

/** Rarity of worn gear (the IMRBT and IMRBV keys) raises the character base by a percentage. */
export function rarityEffects(worn, base) {
  const percent = {};
  for (const { item } of worn) {
    const meta = parseMeta(item.metadata);
    const stat = RARITY_STAT[meta.IMRBT];
    if (stat && Number.isFinite(Number(meta.IMRBV))) percent[stat] = (percent[stat] ?? 0) + Number(meta.IMRBV);
  }
  return Object.entries(percent).filter(([stat]) => Number.isFinite(base?.[stat])).map(([stat, p]) => ({ stat, value: base[stat] * round(p) / 100, percent: round(p) }));
}
