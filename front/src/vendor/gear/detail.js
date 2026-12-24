// What the detail panel shows for one selected source: { label, name, sub, sections: [{ title, rows, list }] }.
// list: the id of the source whose single items the section has.
// A row is { label, value, note } or { text }.
import { rankText } from './base.js';
import { ARTISAN, DAGDA, artisanDamage } from './final-damage.js';
import { STATS } from './info.js';
import { ITEM_KEYS } from './keys.js';
import { parseMeta } from './meta.js';
import { specialUpgrade } from './special.js';
import { itemEffects, ownMagicAttack, sumEffects, weaponPockets, wornItems } from './sources.js';
import { gradeDamage, supportList, SWITCHED } from './stardust.js';
import { artisanEffects, blessEffects, echoList, egoList, ergEffects, holyPoints, metalwareList, oghamCombo, oghamList, relicList, setList, unreadBless, upgradeEffects } from './bonuses.js';

const ERG_TYPE = { __proto__: null, 1: 'S', 2: 'A', 3: 'B' };
const POCKET_LABEL = {
  5: '衣服', 6: '手', 7: '腳', 8: '頭', 9: '長袍', 10: '主手', 11: '主手', 12: '副手', 13: '副手', 14: '副手', 16: '左飾品', 17: '右飾品', 51: '威光', 54: '星塵',
};
const STARDUST = 54;
export const STONE = ['力量', '智力', '敏捷', '意志', '黑色'];

export const shown = (v) => (Number.isFinite(v) ? String(Math.round(v * 100) / 100) : '—');
export const signed = (v) => (v > 0 ? `+${shown(v)}` : shown(v));
/** "[*3%]" is the step of each level, "[5%]" a fixed number. */
const atLevel = (text, level) => plainText(text).replace(/\[(\*?)([\d.]+)([^\]]*)\]/g, (_, step, n, unit) => `${shown(Number(n) * (step ? level : 1))}${unit}`);
const range = (min, max) => (min || max ? `${min ?? 0} ~ ${max ?? 0}` : null);
const plainText = (s) => String(s ?? '').replace(/<[^>]*>/g, '').replaceAll('\\n', '\n').trim();

/** A bonus that is not part of any stat of the panel: it multiplies apart from the extra damage. */
export const finalDamageText = (percent) => `最終傷害 ×${shown(1 + percent / 100)}`;

/** Stat rows in column order. */
/** critCap: only where detailGroups() of crit.js put it. */
const CAP = { key: 'critCap', label: '暴擊率上限', unit: '%' };
export const statRows = (stats) => [...STATS, CAP].filter(({ key }) => stats[key]).map(({ key, label, unit }) => ({ label, value: `${signed(stats[key])}${unit}` }));
const lineRow = (r) => ({ label: r.name ?? r.code ?? `#${r.id}`, value: r.value === null ? '—' : `${shown(r.value)}${r.unit ?? ''}`, note: `Lv.${r.level}` });
const section = (title, rows) => ({ title, rows: rows.filter(Boolean) });
const row = (label, value) => (value === null || value === undefined || value === '' ? null : { label, value });
const unmappedRow = (n) => (n ? { text: `另有 ${n} 項效果不在素質欄位裡，沒有計入。` } : null);

// The game shows the second name. The tables of mogugi have only one.
const enchantName = (option) => option?.local_name2 || option?.local_name;

function enchantRows(title, side, entry, gear, data, unmet) {
  const [idKey, linesKey] = side;
  const id = entry.item[idKey];
  if (!id) return [];
  const only = { pocket: entry.pocket, item: { [idKey]: id, [linesKey]: entry.item[linesKey] } };
  const { enchant, open, inactive, unmapped } = itemEffects(only, gear, { optionsets: data.optionsets, unmet });
  const unread = gear.skillRanks ? 0 : unmapped.filter((l) => l.condSkill || l.cond).length;
  return [{ label: title, value: enchantName(data.optionsets[id]) || `#${id}` }, ...statRows(sumEffects(enchant)),
    ...open.map((o) => ({ check: o.key, on: o.met, text: o.text })),
    ...inactive.map((l) => ({ text: l.skill ? `${data.skills[l.skill]?.local_name ?? `#${l.skill}`}段位不足，有一項加成沒有生效。` : `條件不符合，沒有生效：${l.text}` })),
    unread ? { text: `代碼沒有技能段位資料，有 ${unread} 項加成沒有計入。` } : null, unmappedRow(unmapped.length - unread)];
}

const enchantSection = (entry, gear, data, unmet) => section('魔力賦予', [
  ...enchantRows('接頭', ['enchantPrefix', 'prefixEffects'], entry, gear, data, unmet),
  ...enchantRows('接尾', ['enchantSuffix', 'suffixEffects'], entry, gear, data, unmet)]);

function blessSection(item, data) {
  const bless = blessEffects(item);
  const unread = unreadBless(item);
  return section('聖水', [...statRows(sumEffects(bless.effects)), ...holyPoints(item).map(({ id, points }) => ({ label: `套裝「${data.setElements[id]?.local_name ?? `#${id}`}」`, value: signed(points) })), unread ? { text: `有 ${unread} 項效果讀不到，請用新版 mogugi 重新複製。` } : null, unmappedRow(bless.unmapped.length - unread)]);
}

/** Lines with conditions, as in the enchant section; what has no column is named by its code. */
function linesSection(title, { effects, open, inactive, unmapped }) {
  return section(title, [...statRows(sumEffects(effects)), ...open.map((o) => ({ check: o.key, on: o.met, text: o.text })),
    ...inactive.map((l) => ({ text: `條件不符合，沒有生效：${l.text}` })),
    unmapped.length ? { text: `另有 ${unmapped.length} 項效果沒有計入（代碼 ${[...new Set(unmapped.map((l) => l.code))].join('、')}）。` } : null]);
}

function ergSection(item, data) {
  const erg = ergEffects(item, data);
  return section('聚能基本效果', erg ? [...statRows(sumEffects(erg.effects)), unmappedRow(erg.unmapped.length)] : []);
}

// The figures are of the Mabinogi World Wiki; those of S are not checked against the stat window.
function specialSection(up) {
  if (!up) return section('特殊改造', []);
  const note = !up.type ? '代碼看不出是 R 型還是 S 型，沒有計入。' : !up.known ? '沒有這把武器在這個階段的數值，沒有計入。' : null;
  return section(`特殊改造 ${up.label}`, [...statRows(sumEffects(up.effects)), note && { text: note }]);
}

/** Special upgrade and erg in one line, '' for none. */
function upgradeText(item) {
  const meta = parseMeta(item.metadata, ITEM_KEYS);
  const special = specialUpgrade(item);
  return [
    special ? `特殊改造 ${special.label}` : null,
    ERG_TYPE[meta.IMEET] && Number(meta.IMEEL) ? `聚能 ${ERG_TYPE[meta.IMEET]}${meta.IMEEL}` : null,
    Number(meta.IMDEET) && Number(meta.IMDEEL) ? `黑暗聚能 ${meta.IMDEEL} 級` : null,
  ].filter(Boolean).join('・');
}

/** { name, upgrades } of the weapon in the main hand, or null. */
export function mainWeapon(gear, data, weaponSet) {
  const item = (gear.items ?? []).find((e) => e.pocket === weaponPockets(weaponSet)[0])?.item;
  return item ? { name: data.names[item.id] ?? `#${item.id}`, upgrades: upgradeText(item) } : null;
}

function artisanSection({ item, pocket }, gear, unmet) {
  const own = linesSection('工匠改造', artisanEffects(item, gear, { pocket, unmet }));
  const extra = [10, 11].includes(pocket) ? artisanDamage(item, gear.capturedAt) : null;
  if (!extra) return own;
  const text = { true: finalDamageText(extra.percent), false: `已過期（${extra.until.slice(0, 10)}）` }[extra.active] ?? '讀不到代碼的時間，沒有計入';
  return { ...own, rows: [...own.rows, { label: ARTISAN, value: text, note: extra.active ? `到 ${extra.until}` : '' }] };
}

function itemDetail(entry, gear, data, weaponSet, unmet) {
  const { item, pocket } = entry;
  const meta = parseMeta(item.metadata, ITEM_KEYS);
  const special = specialUpgrade(item);
  const percent = (v) => (v ? `${shown(v)}%` : null);
  const sub = upgradeText(item);
  const ego = egoList(gear, data).find((e) => e.pocket === pocket);
  const setIds = new Set([...(data.itemSets.get(item.id) ?? []).map((r) => r.set_element_id), ...holyPoints(item).map((p) => p.id)]);
  const sets = setList(wornItems(gear, weaponSet).map((e) => e.item), data).filter((s) => setIds.has(s.id));
  return {
    label: POCKET_LABEL[pocket] ?? '裝備', name: data.names[item.id] ?? `#${item.id}`, sub,
    sections: [
      section('道具屬性', [
        row('攻擊', range(item.attackMin, item.attackMax)), row('平衡性', percent(item.balance)), row('暴擊率', percent(item.critical)),
        row('防禦', item.defense), row('保護', item.protection), row('魔防', Number(meta.MDEF) || null), row('魔保', Number(meta.MPROT) || null), row('魔法攻擊力', ownMagicAttack(item.metadata) || null),
        item.id === DAGDA.id ? row('所有攻擊', finalDamageText(DAGDA.percent)) : null,
        Number(meta.IMRBT) === 6 ? row('武器等級額外傷害', percent(Number(meta.IMRBV))) : null]),
      enchantSection(entry, gear, data, unmet),
      section('細工', metalwareList(item, data).map(lineRow)),
      blessSection(item, data),
      specialSection(special),
      ergSection(item, data),
      artisanSection(entry, gear, unmet),
      linesSection('改造・聖火', upgradeEffects(item, gear, { pocket, unmet })),
      section('精靈武器', (ego?.rows ?? []).map((r) => ({ label: r.name ?? `#${r.id}`, value: `Lv.${r.level}`, help: atLevel(r.description, r.level) }))),
      section('套裝效果', sets.map((s) => ({ label: s.name, value: `${s.points ?? '—'}/${s.need}`, note: `${s.active ? '已生效' : '未生效'}${s.holy ? `・含聖水 ${s.holy}` : ''}` }))),
    ],
  };
}

function echoDetail(stone) {
  return {
    label: '回音石', name: `回音石（${STONE[stone.colour] ?? '—'}）`, sub: stone.level ? `${stone.level} 級` : '',
    sections: [section('固有能力', stone.effects.length ? statRows(sumEffects(stone.effects)) : [{ text: '代碼讀不到固有能力，沒有計入。' }]),
      section('覺醒能力', stone.awakening.map((a) => ({ ...lineRow(a), ...(a.value !== null && { value: `${signed(a.value)}${a.unit ?? ''}` }) })))],
  };
}

/** Why a list has no rows. */
function emptyText(id, gear) {
  if (id === 'farm' && !Array.isArray(gear.farm)) return '代碼沒有農場資料。進一次自己的農場再輸出代碼。';
  if (id === 'totem' && !Array.isArray(gear.totems)) return '代碼沒有圖騰資料。';
  return ['farm', 'totem'].includes(id) ? '沒有會加素質的項目' : null;
}

/** The name alone, and below it what is special: a pet house, that something higher counts, effects without a stat. */
function placedRow(r) {
  const state = r.label.replace(/^(?:圖騰|農場(?:（(.*)）)?)$/, '$1');
  const unmapped = r.unmapped - (r.stats.critCap ? 1 : 0); // shown as the cap
  return { label: r.name ?? `#${r.itemId}`, note: [state, unmapped ? `另有 ${unmapped} 項效果不在素質欄位裡` : ''].filter(Boolean).join('；') };
}

function groupDetail(group, gear) {
  const placed = ['farm', 'totem'].includes(group.id);
  const none = group.rows.length ? null : emptyText(group.id, gear);
  return { label: '素質來源', name: group.name, sub: '', sections: [section('合計', none ? [{ text: none }] : statRows(group.sum)),
    { list: group.id, ...section('各項', group.rows.map((r) => ({ ...(placed ? placedRow(r) : { label: `${r.name ?? ''} ${r.rank ? rankText(r.rank) : r.label === '技能' ? '' : r.label}`.trim() }), value: statRows(r.stats).map((s) => `${s.label} ${s.value}`).join('、') || (r.finalDamage ? finalDamageText(r.finalDamage) : '—') }))) }] };
}

function stardustDetail(stardust = {}, name, data) {
  const { grade, levels, enabled, supportDamage: bonus } = stardust;
  const state = (id) => (enabled && SWITCHED.includes(id) ? `・${enabled.includes(id) ? '啟用' : '未啟用'}` : '');
  const none = grade === undefined ? '代碼沒有星塵的等級，請用新版 mogugi 重新複製。' : grade === 0 ? '沒有星塵。' : null;
  return { label: '星塵', name, sub: grade ? `${grade} 級` : '', sections: [
    section('星塵', [none && { text: none }, grade ? row('支援效果傷害', `×${gradeDamage(grade)}`) : null,
      row('形象的支援傷害加成', bonus === undefined ? '未讀到' : bonus ? `+${shown(bonus)}%` : '沒有'),
      grade && !enabled ? row('啟用（爆破、閃焰、籠罩）', '未讀到') : null]),
    section('支援效果', !grade ? [] : levels ? supportList(stardust, data).map((e) => ({ label: e.name, value: `Lv.${e.level}${state(e.id)}`, help: e.text })) : [{ text: '代碼沒有支援效果的等級。' }])] };
}

const NOTHING = (label) => ({ label, name: '沒有裝備', sub: '', sections: [] });

/** selected: p:<pocket>, ogham:<slot>, farm:<key>, totem:<index> or group:<id>. */
export function detailOf(selected, gear, data, { weaponSet, groups, unmet }) {
  const [kind, ...rest] = selected.split(':');
  const id = rest.join(':');
  const pocket = Number(id);
  if (kind === 'group') return groupDetail(groups.find((g) => g.id === id), gear);
  if (kind === 'ogham') {
    const o = oghamList(gear, data).find((x) => x.slot === pocket);
    if (!o) return NOTHING(`歐甘符文 ${id}`);
    const combo = oghamCombo(gear, data);
    return { label: `歐甘符文 ${id}`, name: o.name ?? `#${o.kind}`, sub: `${o.level} 級`, sections: [
      section('效果', o.lines.map((text) => ({ text }))),
      section('組合效果', combo ? [{ text: combo.local_name }, { text: plainText(combo.effect_description) }] : [])] };
  }
  const entry = (gear.items ?? []).find((e) => e.pocket === pocket);
  if (pocket >= 62 && pocket <= 64) return entry ? echoDetail(echoList(gear, data).find((e) => e.pocket === pocket)) : NOTHING('回音石');
  if (pocket >= 32 && pocket <= 35) {
    const r = relicList(gear, data).find((e) => e.pocket === pocket);
    return r ? { label: '遺物', name: r.name ?? `#${r.itemId}`, sub: r.level ? `${r.level} 級` : '', sections: [section('效果', [r.text ? { text: r.text } : { text: '沒有秘法技能加成。' }]),
      enchantSection(entry, gear, data, unmet), blessSection(entry.item, data)] } : NOTHING('遺物');
  }
  if (pocket === STARDUST && (entry?.item || gear.stardust?.grade)) return stardustDetail(gear.stardust, data.names[entry?.item.id] ?? '星塵', data);
  return entry?.item ? itemDetail(entry, gear, data, weaponSet, unmet) : NOTHING(POCKET_LABEL[pocket] ?? '裝備');
}
