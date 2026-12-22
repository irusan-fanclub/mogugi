// Arcana skill rates, all in %. Total = base + max(reforge, echo stone) + ogham + circle + relic + erg + weapon.
import { ITEM_KEYS } from './keys.js';
import { parseMeta } from './meta.js';
import { weaponPockets, wornItems } from './sources.js';
import { echoList, metalwareList, oghamList, relicList } from './bonuses.js';

// parts: [variable, factor]. A string factor is another variable: the text shows only the product.
const BASE = {
  54303: { hit: ['var2', 1] },
  54307: { hit: ['var2', 1], cap: ['var8', 1], chain: ['var9', 1] },
  54306: { hit: ['var2', 'var3'] },
  54305: { hit: ['var2', 'var1'] },
  59121: { hit: ['var3', 100] }, 59122: { hit: ['var3', 100] }, 59123: { hit: ['var3', 100] },
  54102: { hit: ['var1', 1] }, 54103: { hit: ['var1', 1] }, 54104: { hit: ['var1', 1] },
  54101: { hit1: ['var1', 1], hit2: ['var4', 1], hit3: ['var5', 1] },
  54105: { first: ['var1', 1], rest: ['var5', 1] },
  54106: { hit: ['var5', 1] },
  59161: { hit: ['var1', 100] }, 59162: { hit: ['var1', 100] }, 59164: { hit: ['var1', 100] }, 59165: { hit: ['var5', 100] },
};
const TOP_RANK = 18;

const round = (v) => Math.round(v * 100) / 100;

/** Base rates of a skill rank, or null when a number is not in the official text of that rank. */
export function baseRate(data, skillId, level) {
  const row = data.rank(skillId, level, 'base');
  if (!row || !BASE[skillId]) return null;
  const shown = new Set([...String(row.effect_description).matchAll(/(\d+(?:\.\d+)?)%/g)].map((m) => Number(m[1])));
  const out = {};
  for (const [part, [name, factor]] of Object.entries(BASE[skillId])) {
    const product = typeof factor === 'string';
    if (!shown.has(round(row[name] * (product ? row[factor] : factor)))) return null;
    out[part] = round(product ? row[name] : row[name] * factor);
  }
  return out;
}

// code: the ability shared by reforges, echo stones and ogham. circle: field of the hand-filled magic circle bonus.
const CROSS_NOTE = '另加十字槍擊傷害';
const ROWS = {
  7: [
    { key: 'cross', name: '十字槍擊', skill: 54303, part: 'hit', code: 'SkillVar2:54303', circle: 'circleCross' },
    { key: 'bulletHit', name: '彈雨（每發）', skill: 54307, part: 'hit', code: 'SkillVar2:54307', darkErg: 1, weapon: 'bullet' },
    { key: 'bulletCap', name: '彈雨（倍率上限）', skill: 54307, part: 'cap', code: 'SkillVar8:54307', circle: 'circleBulletCap' },
    { key: 'charge', name: '衝射（每發）', skill: 54306, part: 'hit', code: 'SkillVar2:54306', circle: 'circleCharge', erg: { set: 1, column: 'add_var2' } },
    { key: 'retreat', name: '退遠（每發）', skill: 54305, part: 'hit', code: 'SkillVar2:54305', circle: 'circleRetreat' },
    { key: 'artillery', name: '重裝武力', skill: 59121, part: 'hit', code: 'SkillVar3:59121', note: CROSS_NOTE },
    { key: 'cannon', name: '毀滅砲擊', skill: 59122, part: 'hit', code: 'SkillVar3:59122', note: '另加衝射傷害' },
    { key: 'scope', name: '死亡準星', skill: 59123, part: 'hit', code: 'SkillVar3:59123', note: '另加退遠傷害' },
  ],
  9: [
    { key: 'act1', name: '第一幕', skill: 54102, part: 'hit', code: 'SkillVar1:54102', circle: 'circleAct1' },
    { key: 'act2a', name: '第二幕（第 1 段）', skill: 54101, part: 'hit1', code: 'marionette_smash_damage', circle: 'circleAct2' },
    { key: 'act2b', name: '第二幕（第 2 段）', skill: 54101, part: 'hit2', code: 'marionette_smash_damage' },
    { key: 'act2c', name: '第二幕（第 3 段）', skill: 54101, part: 'hit3', code: 'marionette_smash_damage' },
    { key: 'act4', name: '第四幕', skill: 54103, part: 'hit', code: 'SkillVar1:54103', circle: 'circleAct4' },
    { key: 'act6', name: '第六幕', skill: 54104, part: 'hit', code: 'SkillVar1:54104' },
    { key: 'act7First', name: '第七幕（首次被擊）', skill: 54105, part: 'first', code: 'SkillVar1:54105', circle: 'circleAct7', darkErg: 4 },
    { key: 'act7Rest', name: '第七幕（之後被擊）', skill: 54105, part: 'rest', pending: '沒有實測資料' },
    { key: 'act9', name: '第九幕', skill: 54106, part: 'hit', pending: '沒有實測資料' },
    { key: 'strong', name: '重拍強音', skill: 59161, part: 'hit', code: 'SkillVar1:59161', note: '另加第二幕傷害' },
    { key: 'gait', name: '律動步伐', skill: 59162, part: 'hit', code: 'SkillVar7:59162', note: '另加第一幕傷害' },
    { key: 'weave', name: '弦音編織', skill: 59164, part: 'hit', code: 'SkillVar1:59164', note: '另加旋律衝擊傷害' },
    { key: 'interlude', name: '間奏斬擊', skill: 59165, part: 'hit', code: 'SkillVar5:59165', note: '採計第四幕傷害的比例' },
    { key: 'finale', name: '壯麗終曲', skill: 59163, part: 'hit', note: '另加第七幕傷害', pending: '倍率尚未核對' },
  ],
};

/** { [ability code]: row name } of the arcana, to show which reforge lines raise a rate. */
export function rateNames(classId) {
  const out = {};
  for (const d of ROWS[classId] ?? []) if (d.code) out[d.code] ??= d.name.replace(/（第 1 段）$/, '');
  return out;
}

/**
 * bullet_storm_damage and xml_shooting_rush_damage of itemDB_Weapon.xml (tw171, not in gamedata): a gun adds the first to the
 * rate of each bullet and multiplies the charge by the second. Only these guns have them.
 */
const GUN_OWN = {
  __proto__: null,
  1270006: { bullet: 15 }, 1270036: { bullet: 15 }, 1270040: { bullet: 15 }, 1270045: { bullet: 15 },
  1270029: { bullet: 20, charge: 20 }, 1270049: { bullet: 20, charge: 20 },
};
export const gunOwn = (itemId) => GUN_OWN[itemId] ?? {};

/** Erg of the main weapon: the dark one raises a skill, the normal one does so only in its extra columns. */
function ergRate(item, { darkErg, erg }, data) {
  const meta = parseMeta(item?.metadata, ITEM_KEYS);
  const set = Number(meta.IMEWSI);
  if (darkErg === set) return data.erg({ dark: true, type: Number(meta.IMDEET), level: Number(meta.IMDEEL), weaponSet: set })?.base_var1 ?? 0;
  if (erg?.set === set) return Number(data.erg({ dark: false, type: Number(meta.IMEET), level: Number(meta.IMEEL), weaponSet: set })?.[erg.column]) || 0;
  return 0;
}

/** { [ability code]: { level, value, echo } }: the worn reforges added up, or the echo stone when it is larger. */
export function reforgeTotals(gear, data, weaponSet) {
  const out = {};
  for (const r of wornItems(gear, weaponSet).flatMap(({ item }) => metalwareList(item, data))) {
    if (r.value === null) continue;
    out[r.code] ??= { level: 0, value: 0, echo: false };
    out[r.code].level += r.level;
    out[r.code].value += r.value;
  }
  for (const a of echoList(gear, data).flatMap((e) => e.awakening)) {
    if (a.value > (out[a.code]?.value ?? 0)) out[a.code] = { level: a.level, value: a.value, echo: true };
  }
  return out;
}

function oghamTotals(gear, data) {
  const out = {};
  for (const a of oghamList(gear, data).flatMap((o) => o.abilities)) {
    if (!a.ability_code) continue;
    const factor = Number(/\[\*([\d.]+)\]/.exec(a.description)?.[1] ?? 1);
    out[a.ability_code] = (out[a.ability_code] ?? 0) + a.value * factor;
  }
  return out;
}

/**
 * Rows for the current arcana, or null when it is not supported.
 * ranks: { [skillId]: rank } picked by the player; manual: the circle fields.
 */
export function rateRows(gear, data, { weaponSet = 'I', ranks = {}, manual = {} } = {}) {
  const defs = ROWS[gear.profile?.multiClass?.currentClassId];
  if (!defs) return null;
  const reforges = reforgeTotals(gear, data, weaponSet);
  const oghams = oghamTotals(gear, data);
  const relics = relicList(gear, data);
  const main = (gear.items ?? []).find((e) => e.pocket === weaponPockets(weaponSet)[0])?.item;
  return defs.map((d) => {
    const known = ranks[d.skill] ?? gear.skillRanks?.[d.skill];
    let rank = known;
    if (rank === undefined) for (rank = TOP_RANK; rank > 0 && !data.rank(d.skill, rank, 'base'); rank--);
    const base = baseRate(data, d.skill, rank)?.[d.part] ?? null;
    const reforge = reforges[d.code]?.value ?? 0;
    const ogham = round(oghams[d.code] ?? 0);
    const circle = Number(manual[d.circle]) || 0;
    const relic = relics.filter((r) => r.skillId === d.skill).reduce((n, r) => n + (r.value ?? 0), 0);
    const erg = ergRate(main, d, data);
    const weapon = gunOwn(main?.id)[d.weapon] ?? 0;
    return {
      key: d.key, name: d.name, skill: d.skill, circleField: d.circle ?? null, note: d.note ?? null, pending: d.pending ?? null,
      rank, assumedRank: known === undefined, base, reforge: round(reforge), reforgeLevel: reforges[d.code]?.level ?? 0, fromEcho: reforges[d.code]?.echo ?? false,
      ogham, circle, relic, erg, weapon, total: base === null ? null : round(base + reforge + ogham + circle + relic + erg + weapon),
    };
  });
}
