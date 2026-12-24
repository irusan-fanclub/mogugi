import { FARM_KEYS } from './keys.js';
import { parseMeta } from './meta.js';
import { sumEffects } from './sources.js';

// Enhancement keys of the special models; KEY + L is the times used, ETL the total. The client (tw v174) has them in the order of the
// potions in ItemDB: strength, dexterity, intelligence, will, luck, life, mana, stamina, maximum damage, critical damage, music.
const ENHANCE = {
  EST: 'str', EDX: 'dex', EIN: 'int', EWL: 'will', ELK: 'luck', ELF: 'life', EMN: 'mana', ESM: 'stamina', EAT: 'attackMax', EMA: 'magicAttack', ECD: 'critDamage', EBD: 'extraDamage',
};
const MUSIC = 'EMU'; // no stat column, so it goes with the texts of the models, which songs.js adds up

/** The music in texts such as 音樂增益技能效果 +3. */
const MUSIC_TEXT = /^(?:音樂(?:增益|技能|buff|效果)+|MusicSkill)\s*\+\s*(\d+)/i;
const musicOf = (texts) => texts.map((t) => Number(MUSIC_TEXT.exec(t)?.[1] ?? 0));
const withMusic = (kind, value) => (value ? { music: { kind, value } } : {});

function enhancement(text) {
  const effects = [];
  const unmapped = [];
  for (const [key, raw] of Object.entries(parseMeta(text, FARM_KEYS))) {
    const value = Number(raw);
    if (!/^E[A-Z]{2}$/.test(key) || key === 'ETL' || !value) continue;
    if (ENHANCE[key]) effects.push({ stat: ENHANCE[key], value });
    else if (key === MUSIC) unmapped.push(`音樂技能效果 +${value}`);
    else unmapped.push(`${key}:${raw}`);
  }
  return { effects, unmapped };
}

/**
 * Which models compete: ordinary ones among themselves, and special ones, dolls and actors among themselves; the two add up.
 * The game tables only tell them apart by the "ex" before the bonus id (AdditionalBonusID of PrivateFarm.xml).
 */
export const modelKind = ({ additional_bonus_raw: id }) => (/^ex/i.test(id ?? '') ? 'special' : 'ordinary');

/** For models the tables do not know. */
const guessKind = (name, text) => (/特別模型$/.test(name ?? '') || parseMeta(text, FARM_KEYS).ETL !== undefined || Object.values(enhancement(text)).some((l) => l.length) ? 'special' : 'ordinary');

/** Of each kind only the highest value of a stat counts; the first one wins a tie. */
function keepHighest(rows) {
  const best = {};
  const slot = (row, stat) => `${row.kind}:${stat}`;
  for (const row of rows) {
    for (const [stat, value] of Object.entries(row.best)) if (!(best[slot(row, stat)]?.best[stat] >= value)) best[slot(row, stat)] = row;
  }
  return rows.map((row) => {
    const { best: own, kind, ...rest } = row;
    const effects = Object.entries(own).filter(([stat]) => best[slot(row, stat)] === row).map(([stat, value]) => ({ stat, value }));
    return { ...rest, effects, covered: !effects.length && Object.keys(own).length > 0 };
  });
}

/**
 * One row per slot; only a slot with a pet in it gives its effect. The slots add to the models,
 * and only the highest of a stat counts among them. A player confirmed both.
 */
function petRows(placed, houses) {
  return placed.flatMap(({ facility, text }) => {
    const house = houses?.[facility];
    const meta = parseMeta(text, FARM_KEYS);
    return (house?.slots ?? []).map((slot, i) => {
      const resting = Boolean(meta[`PHSLOT${i + 1}`]);
      const given = resting ? slot.effects : [];
      const raw = given.filter((e) => e.raw).map((e) => e.raw);
      return {
        key: `pet:${facility}:${i + 1}`, itemId: house.itemId, name: `${house.name ?? `#${facility}`} 第 ${i + 1} 格：${slot.text}`,
        best: sumEffects(given.filter((e) => e.stat)), unmapped: raw, kind: 'pet', ...withMusic('pet', Math.max(0, ...musicOf(raw))), pet: { resting },
      };
    });
  });
}

/** Set effects of the models placed; the game text says they compete with ordinary models. */
function setRows(placed, sets) {
  return sets.flatMap(({ id, name, facilities, steps }) => {
    const count = facilities.filter((f) => placed.has(f)).length;
    const best = {};
    const unmapped = [];
    for (const step of steps.filter((s) => s.count <= count)) {
      for (const { stat, value, raw } of step.effects) {
        if (stat) best[stat] = Math.max(best[stat] ?? -Infinity, value);
        else unmapped.push(raw);
      }
    }
    return Object.keys(best).length || unmapped.length ? [{ key: `set:${id}`, itemId: null, name: `${name}（組合效果）`, best, unmapped, kind: 'ordinary', ...withMusic('ordinary', Math.max(0, ...musicOf(unmapped))) }] : [];
  });
}

/**
 * One row per model that gives stats. Copies of a model do not stack: each stat takes its best copy.
 * music: { kind, value } of a model that raises the songs, of its best copy. Only the highest of a kind counts there too, see farmMusic() in songs.js.
 * covered: other models give more of everything this one has, so it counts for nothing.
 * data: { farm: { facilities: { [facility]: itemId }, items: { [itemId]: Effect[] } }, names }
 */
export function farmList(gear, data, manual = []) {
  const rows = new Map();
  for (const placed of Array.isArray(gear.farm) ? gear.farm : []) {
    if (!placed) continue;
    const itemId = data.farm.facilities[placed.facility] ?? null;
    const extra = enhancement(placed.text);
    const own = data.farm.items[itemId] ?? [];
    const stats = sumEffects([...own.filter((e) => e.stat), ...extra.effects]);
    const unmapped = [...own.filter((e) => e.raw).map((e) => e.raw), ...extra.unmapped];
    if (!Object.keys(stats).length && !unmapped.length) continue;
    const key = itemId ? `item:${itemId}` : `facility:${placed.facility}`;
    if (!rows.has(key)) rows.set(key, { key, itemId, name: data.names[itemId] ?? null, best: {}, unmapped: [], kind: data.farm.kinds?.[itemId] ?? guessKind(data.names[itemId], placed.text) });
    const row = rows.get(key);
    for (const [stat, value] of Object.entries(stats)) row.best[stat] = Math.max(row.best[stat] ?? -Infinity, value);
    row.unmapped = [...new Set([...row.unmapped, ...unmapped])];
    Object.assign(row, withMusic(row.kind, Math.max(row.music?.value ?? 0, musicOf(unmapped).reduce((n, v) => n + v, 0))));
  }
  const all = (Array.isArray(gear.farm) ? gear.farm : []).filter(Boolean);
  const placed = new Set(all.map((p) => p.facility));
  return [
    ...keepHighest([...rows.values(), ...setRows(placed, data.farm.sets ?? []), ...petRows(all, data.farm.pets)]),
    ...manual.map((m, i) => ({ key: `manual:${i}`, itemId: null, name: m.name, effects: m.effects, unmapped: [] })),
  ];
}

/** The rows hold only what counts, so they add up. */
export function farmTotal(list) {
  return sumEffects(list.flatMap((row) => row.effects));
}
