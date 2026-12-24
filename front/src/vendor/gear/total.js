// The source table: every group, its rows, and how they add up to the stat panel.
import { ITEM_KEYS } from './keys.js';
import { parseMeta } from './meta.js';
import { ALCHEMY, itemEffects, lacksArcanaDamage, sumEffects, totemList, weaponPockets, wornItems } from './sources.js';
import { BASE_MODE, arcanaLevelRows, baseRows, characterBase, knowsCritical, missingBase, skillRows, syncRow } from './base.js';
import { farmList } from './farm.js';
import { ARTISAN, DAGDA, artisanDamage } from './final-damage.js';
import { artisanEffects, awakening, blessEffects, conditionList, echoList, egoList, ergEffects, grandmaster, metalwareList, oghamList, passiveList, rarityEffects, relicList, setList, talentList, titleEffects, upgradeEffects } from './bonuses.js';
import { CONVERSIONS, STATS, converted, critFrom, ewecaPart, raceOf, serverTotals, statTotals, unclassified } from './info.js';
import { arcanaOf } from './arcana/index.js';
import { oghamTotals, rateNames, rateSources, reforgeTotals } from './rates.js';
import { alchemyShared, attackFrom, attributeAttack, balanceBonus, magicShare, masteryAttack, syncBonus, weaponSources } from './attack.js';
import { specialUpgrade } from './special.js';
import { weaponHand } from './weapon-hand.js';
import { weaponKind } from './weapon-kind.js';

const ARMOUR = [[8, '頭'], [5, '衣服'], [6, '手'], [7, '腳'], [9, '長袍'], [16, '左飾品'], [17, '右飾品']];

const FROM_BASE = ['str', 'int', 'dex', 'will', 'luck', 'life', 'mana', 'stamina', 'attackMax', 'attackMin', 'critRate', 'balance', ...ALCHEMY, ...CONVERSIONS.map((c) => c.stat)];

const round = (stats) => Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, Math.round(v * 100) / 100]));
const statsOf = (effects) => round(Object.fromEntries(Object.entries(sumEffects(effects)).filter(([, v]) => v)));
const empty = (label, extra) => ({ label, name: null, stats: {}, ...extra });

/** All a piece of gear gives on its own: stats, unmapped lines, and rates of the current arcana. */
export function itemRow(label, entry, gear, data, unmet) {
  if (!entry) return empty(label);
  const { item, pocket } = entry;
  const own = itemEffects(entry, gear, { optionsets: data.optionsets, unmet });
  const bless = blessEffects(item);
  const reforge = metalwareList(item, data);
  const upgrade = upgradeEffects(item, gear, { pocket, unmet });
  const names = rateNames(gear.profile?.multiClass?.currentClassId);
  return {
    label, pocket, itemId: item.id, name: data.names[item.id] ?? null,
    stats: statsOf([...own.base, ...own.enchant, ...bless.effects, ...upgrade.effects, ...reforge.flatMap((r) => r.effects)]),
    rates: reforge.flatMap((r) => (names[r.code] ? [{ name: names[r.code], value: r.value }] : [])),
    unmapped: own.unmapped.length + bless.unmapped.length + upgrade.unmapped.length,
    assumed: [...own.open, ...upgrade.open].filter((o) => o.met).length,
  };
}

/** Artisan upgrades of worn items, a row each. */
function artisanRows(entries, gear, data, unmet) {
  return entries.filter((e) => e?.item.artisanEffects?.length).map(({ item, pocket }) => {
    const { effects, unmapped, open } = artisanEffects(item, gear, { pocket, unmet });
    return { label: '工匠改造', name: data.names[item.id] ?? `#${item.id}`, stats: statsOf(effects), unmapped: unmapped.length, assumed: open.filter((o) => o.met).length };
  });
}

/** What the current arcana gives apart from its level, which is in the base. */
function arcanaRows(gear, data, sync) {
  const { classes = [], currentClassId } = gear.profile?.multiClass ?? {};
  const c = classes.find((x) => x.classId === currentClassId);
  if (!c) return [];
  const rows = [];
  const name = data.arcana[c.classId]?.local_name ?? `#${c.classId}`;
  if (sync.attack || sync.alchemy || sync.magic || (sync.missing && c.arcanaLevel)) {
    rows.push({ unmapped: sync.missing ? 1 : 0, label: `同步 Lv.${c.arcanaLevel}`, name, stats: statsOf([{ stat: 'attackMax', value: sync.attack }, { stat: 'magicAttack', value: sync.magic }, ...ALCHEMY.map((stat) => ({ stat, value: sync.alchemy }))]) });
  }
  const awake = awakening(gear, data);
  if (awake) {
    const b = awake.bonus;
    // Healing has no column.
    rows.push({ label: `覺醒 Lv.${awake.level}`, name, unmapped: b.healing ? 1 : 0, stats: statsOf([
      { stat: 'attackMin', value: b.attack_min ?? 0 }, { stat: 'attackMax', value: b.attack_max ?? 0 }, { stat: 'magicAttack', value: b.magic_damage ?? 0 },
      { stat: 'arcanaDamage', value: awake.arcanaDamage }, ...ALCHEMY.map((stat) => ({ stat, value: b.alchemy_damage ?? 0 }))]) });
  }
  return rows;
}

/** Stat 99, the part of the server. Codes made before mogugi read it do not have it. */
function pierceRow(gear) {
  const value = gear.panel?.parts?.armorPierce?.[0];
  return Number.isFinite(value) ? { label: '', name: '防禦貫通', stats: value ? { armorPierce: value } : {} } : { label: '代碼沒有這一項，當作 0', name: '防禦貫通', stats: {} };
}

const slots = (label, pockets, found, toRow) => pockets.map((p, i) => {
  const hit = found.find((e) => e.pocket === p);
  return hit ? { label: `${label} ${i + 1}`, ...toRow(hit) } : empty(`${label} ${i + 1}`, { pocket: p });
});

export const BLESSING_STAGES = [1, 2, 3, 4];

function farmLabel({ covered, pet }) {
  if (pet && !pet.resting) return '寵物小屋（沒有寵物）';
  if (covered) return pet ? '寵物小屋（有更高的，未生效）' : '農場（有更高的，未生效）';
  return pet ? '寵物小屋' : '農場';
}

/**
 * The sources of the weapon damage the server sends, which add up to it: [{ label, name, stats }]. Empty when they are not known for the weapon.
 * They are not counted again: the row has the number of the server.
 */
function masteryParts(kind, mastery, gear, data, weaponSet, reforges) {
  const known = weaponSources(kind);
  if (!known || !(mastery.attackMin || mastery.attackMax)) return [];
  const pair = (values) => round(Object.fromEntries(['attackMin', 'attackMax'].map((stat, i) => [stat, values[i]]).filter(([, v]) => Number.isFinite(v) && v)));
  const row = data.rank(known.skill, gear.skillRanks?.[known.skill], raceOf(gear));
  const lines = [...wornItems(gear, weaponSet).flatMap(({ item }) => metalwareList(item, data)), ...echoList(gear, data).flatMap((e) => e.awakening)];
  const nameOf = (code) => lines.find((l) => l.code === code)?.name ?? data.step(code)?.description?.replace(/\s*\([^()]*\)\s*$/, '') ?? code;
  const each = (label, values) => known.codes.map((code, i) => ({ label: label(code), name: nameOf(code), stats: pair(i ? [0, values[code]] : [values[code], 0]) }));
  const talents = talentList(gear, data).map((t) => ({ label: '才能等級', name: t.name,
    stats: pair(known.codes.map((code) => t.unmapped.reduce((n, raw) => n + (raw.startsWith(`${code} `) ? Number(/([-+][\d.]+)$/.exec(raw)?.[1]) || 0 : 0), 0))) }));
  const parts = [{ label: '技能', name: data.skills[known.skill]?.local_name ?? `#${known.skill}`, stats: pair(known.vars.map((v) => row?.[v])) }, ...talents,
    ...each((code) => (reforges[code]?.echo ? '回音石' : '細工'), Object.fromEntries(known.codes.map((code) => [code, reforges[code]?.value]))),
    ...each(() => '歐甘符文', oghamTotals(gear, data))].filter((p) => Object.keys(p.stats).length);
  const rest = pair(['attackMin', 'attackMax'].map((stat) => mastery[stat] - parts.reduce((n, p) => n + (p.stats[stat] ?? 0), 0)));
  return Object.keys(rest).length ? [...parts, { label: '', name: '未知差值', stats: rest }] : parts;
}

/** The rows with the stats of the sync level added to its row, or in a row of their own when there is none. */
function withSync(rows, sync) {
  if (!sync) return rows;
  if (!rows.some((r) => r.label === sync.label)) return [sync, ...rows];
  return rows.map((r) => (r.label === sync.label ? { ...r, stats: round(sumEffects([r, sync].flatMap((x) => Object.entries(x.stats).map(([stat, value]) => ({ stat, value }))))) } : r));
}

/**
 * { groups: [{ name, note, rows, sum }], lists: groups with the single items of a row of the base, totals, unclassified, finalDamage: [{ name, percent }], bullets: stats of the loaded bullets }.
 */
export function sourceTable(gear, data, { weaponSet = 'I', manualFarm = [], blessing = null, unmet, baseMode = BASE_MODE } = {}) {
  const worn = wornItems(gear, weaponSet);
  const at = (pocket) => worn.find((e) => e.pocket === pocket);
  const pockets = weaponPockets(weaponSet);
  const [main, ...off] = pockets;
  const offHeld = off.filter(at);
  const egos = egoList(gear, data, baseMode).filter((e) => pockets.includes(e.pocket));
  // The game adds these while the gun has bullets; the code does not say whether it has.
  const meta = parseMeta(at(main)?.item.metadata, ITEM_KEYS);
  const bullets = [{ stat: 'attackMax', value: Number(meta.GBAMAX) }, { stat: 'attackMin', value: Number(meta.GBAMIN) }].filter((e) => e.value);
  const artisan = artisanDamage(at(main)?.item, gear.capturedAt);
  const weapon = [
    itemRow('主手', at(main), gear, data, unmet),
    ...(offHeld.length > 1 ? offHeld.map((p) => itemRow(`副手（${p}）`, at(p), gear, data, unmet)) : [itemRow('副手', at(offHeld[0] ?? off[0]), gear, data, unmet)]),
    ...[main, ...offHeld].map(at).flatMap((e) => {
      const erg = e && ergEffects(e.item, data);
      return erg ? [{ label: '聚能', name: `${erg.level} 級`, stats: statsOf(erg.effects), unmapped: erg.unmapped.length }] : [];
    }),
    ...[main, ...offHeld].map(at).flatMap((e) => {
      const up = e && specialUpgrade(e.item);
      return up ? [{ label: '特殊改造', name: up.label, stats: statsOf(up.effects), unmapped: up.known ? 0 : 1, noFigure: !up.known }] : [];
    }),
    ...artisanRows([main, ...offHeld].map(at), gear, data, unmet),
    ...(artisan?.active ? [{ label: '工匠改造', name: ARTISAN, stats: {}, finalDamage: artisan.percent }] : []),
    ...egos.map((e) => ({ label: '精靈武器', name: null, stats: statsOf(e.effects), pocket: e.pocket })),
    ...(bullets.length ? [{ label: '子彈', name: null, stats: statsOf(bullets), pocket: main }] : []),
  ];
  const sets = setList(worn.map((e) => e.item), data).filter((s) => s.active);
  const { titleId, optionTitleId } = gear.profile?.titles ?? {};
  const classId = gear.profile?.multiClass?.currentClassId;
  const title = (label, id) => {
    const t = titleEffects(id, data, classId);
    return t ? { label, name: t.name, stats: statsOf(t.effects), unmapped: t.unmapped.length } : empty(label);
  };
  const oghams = oghamList(gear, data);
  const echoes = echoList(gear, data);
  const master = grandmaster(gear, data);
  const relicRow = (r) => {
    const { stats, unmapped, assumed } = itemRow('', at(r.pocket), gear, data, unmet);
    return { pocket: r.pocket, itemId: r.itemId, name: r.name, stats: r.enabled ? stats : {}, unmapped, assumed: r.enabled ? assumed : 0, text: r.text };
  };
  const kind = weaponKind(at(main)?.item.id);
  const race = raceOf(gear);
  const current = (gear.profile?.multiClass?.classes ?? []).find((c) => c.classId === classId);
  const syncLevel = data.arcanaSync(classId, current?.arcanaLevel);
  const hand = at(main) ? weaponHand(at(main).item.id) : null;
  const sync = syncBonus(arcanaOf(classId).sync, kind, syncLevel, hand);
  const mastery = masteryAttack(kind, gear.panel?.parts?.weaponAttack);
  const rarity = rarityEffects(worn, characterBase(gear, data, baseMode));
  const plain = (r) => ({ name: r.name, stats: statsOf(r.effects), unmapped: r.unmapped?.length ?? 0 });

  const conditions = conditionList(gear, data); // as they were when the code was copied
  const stage = gear.blessing ?? blessing;
  const stageFrom = gear.blessing === undefined ? '自己填' : '';

  const labelOf = (key) => STATS.find((s) => s.key === key).label;
  // Of the reforges and the echo stones the larger counts for each skill, so the other is marked.
  const names = rateNames(classId);
  const reforges = reforgeTotals(gear, data, weaponSet);
  const sourceRates = rateSources(classId);
  const weaponParts = masteryParts(kind, mastery, gear, data, weaponSet, reforges);
  const best = Object.fromEntries(Object.entries(reforges).filter(([code]) => names[code]).map(([code, b]) => [names[code], b]));
  const stoneRates = (e) => e.awakening.flatMap((a) => (names[a.code] && a.value > 0 ? [{ name: names[a.code], value: a.value }] : []));
  const marked = (rates, echo) => rates.map((r) => (!best[r.name] || (best[r.name].echo === echo && (!echo || best[r.name].value === r.value)) ? r : { ...r, unused: true }));

  const groups = [
    { id: 'base', name: '基礎值', rows: baseRows(gear, data, baseMode) },
    { id: 'weapon', name: '武器', rows: weapon },
    { id: 'armour', name: '防具・飾品', rows: [
      ...ARMOUR.map(([p, label]) => itemRow(label, at(p), gear, data, unmet)),
      ...artisanRows(ARMOUR.map(([p]) => at(p)), gear, data, unmet),
      ...sets.map((s) => ({ label: '套裝', name: s.name, stats: statsOf(s.effects) })),
      ...(rarity.length ? [{ label: '裝備等級', name: rarity.map((e) => `${labelOf(e.stat)} ${e.percent}%`).join('、'), stats: statsOf(rarity) }] : [])] },
    { id: 'title', name: '稱號', rows: [title('稱號', titleId), title('第二稱號', optionTitleId)] },
    { id: 'relic', name: '遺物', rows: slots('遺物', [32, 33, 34, 35], relicList(gear, data), (r) => ({ ...relicRow(r), rates: sourceRates.relic(r) })) },
    { id: 'echo', name: '回音石', rows: slots('回音石', [62, 63, 64], echoes, (e) => ({ pocket: e.pocket, itemId: e.itemId, name: e.level ? `Lv.${e.level}` : null, stats: statsOf([...e.effects, ...e.awakening.flatMap((a) => a.effects)]), rates: marked(stoneRates(e), true),
      awakening: e.awakening.map(({ name, code, level, value, unit = '' }) => ({ name: name ?? code, level, value, unit })) })) },
    { id: 'ogham', name: '歐甘符文', rows: [1, 2, 3, 4, 5].map((slot) => {
      const o = oghams.find((x) => x.slot === slot);
      return o ? { label: `符文 ${slot}`, slot, kind: o.kind, name: o.name, stats: statsOf(o.effects), text: o.lines.join('、'), rates: sourceRates.ogham(o) } : empty(`符文 ${slot}`, { slot });
    }) },
    { id: 'aura', name: '威光・星塵', rows: [{ ...itemRow('威光', at(51), gear, data, unmet), ...(at(51)?.item.id === DAGDA.id ? { name: DAGDA.name, finalDamage: DAGDA.percent } : {}) }, itemRow('星塵', at(54), gear, data, unmet)] },
    { id: 'farm', name: '農場物品', rows: farmList(gear, data, manualFarm).map((r) => ({ label: farmLabel(r), covered: r.covered ?? false, key: r.key, itemId: r.itemId, ...plain(r) })) },
    { id: 'totem', name: '圖騰', rows: totemList(gear, data.names).map((r) => ({ label: '圖騰', itemId: r.itemId, ...plain(r) })) },
    { id: 'passive', name: '技能被動', rows: passiveList(gear, data, at(main)?.item.id, baseMode).map((p) => ({ label: '技能', ...plain(p) })) },
    ...(conditions.length ? [{ id: 'condition', name: '活動增益', rows: conditions.map((r) => ({ label: r.label, ...plain(r), ...(r.finalDamage ? { finalDamage: r.finalDamage } : {}) })) }] : []),
    // The game text gives every attribute +1 per stage.
    ...(BLESSING_STAGES.includes(stage) ? [{ id: 'blessing', name: '布蘿妮的祝福', note: stageFrom, rows: [
      { label: stageFrom, name: `第 ${stage} 階`, stats: Object.fromEntries(['str', 'int', 'dex', 'will', 'luck'].map((k) => [k, stage])) }] }] : []),
    { id: 'talent', name: '才能等級加成', rows: [
      ...talentList(gear, data).map((t) => ({ label: `Lv.${t.level}`, ...plain(t) })),
      ...(master ? [{ label: '一代宗師', ...plain(master) }] : [])] },
    { id: 'arcana', name: '秘法同步・覺醒', rows: arcanaRows(gear, data, sync) },
    { id: 'mastery', name: '武器傷害加成', rows: [{ label: '', name: '手上武器種類的傷害', stats: round(Object.fromEntries(Object.entries(mastery).filter(([, v]) => v))), ...(weaponParts.length && { id: 'weapon', children: weaponParts }) }] },
    // Life, mana and stamina of eweca are worked out from its strength: an assumption.
    { id: 'eweca', name: '艾維卡', rows: [{ label: '', name: '艾維卡的月光', stats: statsOf(Object.entries(ewecaPart(gear)).map(([stat, value]) => ({ stat, value: value ?? 0 }))) }] },
  ];
  for (const row of groups.filter((g) => !['echo', 'ogham', 'relic'].includes(g.id)).flatMap((g) => g.rows)) if (row.rates) row.rates = marked(row.rates, false);
  const total = (rows) => round(rows.reduce((sum, r) => {
    for (const [k, v] of Object.entries(r.stats)) sum[k] = (sum[k] ?? 0) + v;
    return sum;
  }, {}));
  const summed = (g) => {
    g.sum = total(g.rows);
    return g;
  };
  groups.forEach(summed);
  const lists = [{ id: 'skill', name: '技能加成', rows: skillRows(gear, data) },
    { id: 'arcana', name: '秘法等級加成', rows: [...arcanaLevelRows(gear, data), ...withSync(groups.find((g) => g.id === 'arcana').rows, syncRow(gear, data))] }].map(summed);
  // Echo stone innate values and eweca meet the caps differently, so they go in apart from the other sources.
  const sources = total([
    ...groups.filter((g) => g.id !== 'echo' && g.id !== 'eweca').flatMap((g) => g.rows),
    { stats: statsOf(echoes.flatMap((e) => e.awakening.flatMap((a) => a.effects))) }]);
  // The client adds these to the window by itself, so the server sum lacks them (iruneko character-parameter.md).
  const inServer = { ...sources, attackMax: (sources.attackMax ?? 0) - mastery.attackMax, attackMin: (sources.attackMin ?? 0) - mastery.attackMin };
  const lacking = (list, stats) => { for (const { stat, value } of list) if (stats.includes(stat)) inServer[stat] -= value; };
  lacking([...(master?.effects ?? []), ...bullets], ['attackMax', 'attackMin']);
  lacking(egos.flatMap((e) => e.effects), ['attackMax', 'attackMin', ...ALCHEMY]);
  lacking(sets.flatMap((s) => s.effects), ['attackMax', 'magicAttack', ...ALCHEMY]);
  lacking([{ stat: 'attackMax', value: sync.attack }, { stat: 'magicAttack', value: sync.magic }, ...ALCHEMY.map((stat) => ({ stat, value: sync.alchemy }))].filter((e) => e.value), ['attackMax', 'magicAttack', ...ALCHEMY]);
  const condition = statsOf(echoes.flatMap((e) => e.effects));
  // The game turns attribute totals into defence and magic on top of the server sum.
  const before = statTotals(gear, sources, { condition });
  const valueOf = (keys) => Object.fromEntries(keys.map((k) => [k, before[k].value]));
  const given = converted(before);
  const magicDamage = magicShare(arcanaOf(classId).sync, syncLevel, hand, before.magicAttack.value === null ? null : before.magicAttack.value + (given.magicAttack ?? 0));
  const attack = attributeAttack(kind, valueOf(['str', 'int', 'dex', 'will', 'luck']), race);
  const balance = balanceBonus(before.dex.value);
  const crit = critFrom(before);
  const alchemy = alchemyShared(valueOf(['life', 'mana', 'stamina']), gear.panel?.limits, ewecaPart(gear), condition);
  groups.push(summed({ id: 'converted', name: '素質換算', rows: CONVERSIONS.filter(({ stat }) => given[stat])
    .map(({ stat, from }) => ({ label: labelOf(from), name: labelOf(stat), stats: { [stat]: given[stat] } }))
    .concat(
      attack ? ['attackMax', 'attackMin'].map((stat) => ({ label: attackFrom(kind, race), name: labelOf(stat), stats: round({ [stat]: attack[stat] }) })) : [],
      magicDamage ? [{ label: labelOf('magicAttack'), name: '秘法同步：最大傷害、最小傷害', stats: round({ attackMax: magicDamage, attackMin: magicDamage }) }] : [],
      crit ? [{ label: '幸運＋意志', name: '暴擊率', stats: round({ critRate: crit }) }] : [],
      // The formula of the balance and the caps of the alchemy one are assumptions.
      balance ? [{ label: '敏捷', name: '平衡性', stats: { balance } }] : [],
      alchemy ? [{ label: '生命＋魔法＋耐力', name: '鍊金術傷害', stats: Object.fromEntries(ALCHEMY.map((stat) => [stat, alchemy])) }] : [],
      given.armorPierce !== undefined ? [pierceRow(gear)] : [],
    ) }));
  const all = total([{ stats: sources }, { stats: groups.at(-1).sum }]);
  const totals = statTotals(gear, all, { condition });
  const add = (key, note) => { totals[key].partial = [totals[key].partial, note].filter(Boolean).join('、'); };
  const missing = (keys, known) => { if (known === null) for (const k of keys) add(k, '未含素質換算'); };
  // A number the tables do not have is not 0: the totals it belongs to say so.
  const lacks = [...[main, ...offHeld].map(at).flatMap((e) => (e && ergEffects(e.item, data)?.lacks) ?? []),
    ...(sync.missing && current?.arcanaLevel ? ({ alchemy: ALCHEMY, magic: ['magicAttack'] }[arcanaOf(classId).sync.kind] ?? ['attackMax']) : [])];
  for (const k of lacks) add(k, '缺遊戲資料');
  // Attributes and pools, and all that is made of them.
  const incomplete = baseMode === 'packet' ? [] : missingBase(gear);
  if (incomplete.length) for (const k of FROM_BASE) add(k, `缺${incomplete.join('、')}`);
  if (!knowsCritical(gear, data)) add('critDamage', '未含技能「暴擊」');
  if (lacksArcanaDamage(gear)) totals.arcanaDamage.partial = '代碼缺圖騰的數值，請用新版 mogugi 重新複製';
  missing(['attackMax', 'attackMin'], attack);
  missing(['balance'], balance);
  missing(['critRate'], crit);
  missing(ALCHEMY, alchemy);
  const rest = unclassified(gear, inServer, { condition });
  // Attributes we miss also cost what is made from them: the same formulas with the totals of the server give the gap.
  const wrap = (values) => Object.fromEntries(Object.entries(values).map(([k, value]) => [k, { value }]));
  const server = serverTotals(gear);
  const made = (t) => {
    const shared = alchemyShared(t, gear.panel?.limits, ewecaPart(gear), condition);
    const critRate = critFrom(wrap(t));
    return { ...converted(wrap(t)), ...(critRate === null ? {} : { critRate }), ...attributeAttack(kind, t, race), ...(shared === null ? {} : Object.fromEntries(ALCHEMY.map((k) => [k, shared]))) };
  };
  const ours = made(valueOf(Object.keys(server)));
  for (const [k, v] of Object.entries(made(server))) {
    if (ours[k] === undefined || (rest[k] === null && k !== 'armorPierce' && !ALCHEMY.includes(k))) continue;
    rest[k] = Math.round(((rest[k] ?? 0) + v - ours[k]) * 100) / 100;
  }
  const finalDamage = groups.flatMap((g) => g.rows).filter((r) => r.finalDamage).map((r) => ({ name: r.name, percent: r.finalDamage }));
  return { groups, lists, totals, unclassified: rest, finalDamage, bullets: statsOf(bullets) };
}
