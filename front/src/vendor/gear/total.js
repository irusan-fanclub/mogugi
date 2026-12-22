// The source table: every group, its rows, and how they add up to the stat panel.
import { ITEM_KEYS } from './keys.js';
import { parseMeta } from './meta.js';
import { ALCHEMY, itemEffects, lacksArcanaDamage, sumEffects, totemList, weaponPockets, wornItems } from './sources.js';
import { farmList } from './farm.js';
import { ARTISAN, DAGDA, artisanDamage } from './final-damage.js';
import { artisanEffects, blessEffects, conditionList, echoList, egoList, ergEffects, grandmaster, metalwareList, oghamList, passiveList, rarityEffects, relicList, setList, talentList, titleEffects, upgradeEffects } from './bonuses.js';
import { CONVERSIONS, STATS, converted, critFrom, ewecaPart, raceOf, serverTotals, statTotals, unclassified } from './info.js';
import { arcanaOf } from './arcana/index.js';
import { rateNames } from './rates.js';
import { alchemyShared, attackFrom, attributeAttack, balanceBonus, masteryAttack, syncBonus } from './attack.js';
import { specialUpgrade } from './special.js';
import { weaponKind } from './weapon-kind.js';

const ARMOUR = [[8, '頭'], [5, '衣服'], [6, '手'], [7, '腳'], [9, '長袍'], [16, '左飾品'], [17, '右飾品']];
const STAT_BONUS = ['life', 'mana', 'stamina', 'str', 'int', 'dex', 'will', 'luck'];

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

function skillRows(gear, data) {
  const race = raceOf(gear);
  const rows = [];
  for (const [id, rank] of Object.entries(gear.skillRanks ?? {})) {
    const sum = {};
    for (let level = 1; level <= rank; level++) {
      const r = data.rank(id, level, race);
      if (r) for (const stat of STAT_BONUS) if (r[`bonus_${stat}`]) sum[stat] = (sum[stat] ?? 0) + r[`bonus_${stat}`];
    }
    if (Object.keys(sum).length) rows.push({ label: '技能', name: data.skills[id]?.local_name ?? `#${id}`, stats: round(sum), inBase: true });
  }
  return rows;
}

function arcanaRows(gear, data, sync) {
  const { classes = [], currentClassId } = gear.profile?.multiClass ?? {};
  const rows = [];
  for (const c of classes) {
    const level = data.arcanaLevel(c.exp);
    const name = data.arcana[c.classId]?.local_name ?? `#${c.classId}`;
    const values = String(data.arcanaBonus(c.classId, level, raceOf(gear))?.stat_bonus ?? '').split('|').map(Number);
    rows.push({ label: level === null ? '等級未知' : `Lv.${level}`, name, inBase: true, stats: statsOf(STAT_BONUS.map((stat, i) => ({ stat, value: values[i] || 0 }))) });
    if (c.classId !== currentClassId) continue;
    if (sync.attack || sync.alchemy || (sync.missing && c.arcanaLevel)) {
      rows.push({ unmapped: sync.missing ? 1 : 0, label: `同步 Lv.${c.arcanaLevel}`, name, stats: statsOf([{ stat: 'attackMax', value: sync.attack }, ...ALCHEMY.map((stat) => ({ stat, value: sync.alchemy }))]) });
    }
    const awake = data.awakeningLevel(c.awakeningExp);
    const b = data.awakeningBonus(c.classId, awake);
    if (b) {
      rows.push({ label: `覺醒 Lv.${awake}`, name, stats: statsOf([
        { stat: 'attackMin', value: b.attack_min ?? 0 }, { stat: 'attackMax', value: b.attack_max ?? 0 }, { stat: 'magicAttack', value: b.magic_damage ?? 0 },
        ...ALCHEMY.map((stat) => ({ stat, value: b.alchemy_damage ?? 0 }))]) });
    }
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
 * { groups: [{ name, note, rows, sum, inBase }], totals, unclassified, finalDamage: [{ name, percent }], bullets: stats of the loaded bullets }.
 * inBase rows are listed but not added: the server already counts them in the character base.
 */
export function sourceTable(gear, data, { weaponSet = 'I', manualFarm = [], blessing = null, unmet } = {}) {
  const worn = wornItems(gear, weaponSet);
  const at = (pocket) => worn.find((e) => e.pocket === pocket);
  const pockets = weaponPockets(weaponSet);
  const [main, ...off] = pockets;
  const offHeld = off.filter(at);
  const egos = egoList(gear, data).filter((e) => pockets.includes(e.pocket));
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
  const sync = syncBonus(arcanaOf(classId).sync, kind, data.arcanaSync(classId, current?.arcanaLevel));
  const mastery = masteryAttack(kind, gear.panel?.parts?.weaponAttack);
  const rarity = rarityEffects(worn, gear.panel?.parts?.base);
  const plain = (r) => ({ name: r.name, stats: statsOf(r.effects), unmapped: r.unmapped?.length ?? 0 });

  const conditions = conditionList(gear, data); // as they were when the code was copied
  const stage = gear.blessing ?? blessing;
  const stageFrom = gear.blessing === undefined ? '自己填' : '';

  const labelOf = (key) => STATS.find((s) => s.key === key).label;
  const groups = [
    { id: 'weapon', name: '武器', rows: weapon },
    { id: 'armour', name: '防具・飾品', rows: [
      ...ARMOUR.map(([p, label]) => itemRow(label, at(p), gear, data, unmet)),
      ...artisanRows(ARMOUR.map(([p]) => at(p)), gear, data, unmet),
      ...sets.map((s) => ({ label: '套裝', name: s.name, stats: statsOf(s.effects) })),
      ...(rarity.length ? [{ label: '裝備等級', name: rarity.map((e) => `${labelOf(e.stat)} ${e.percent}%`).join('、'), stats: statsOf(rarity) }] : [])] },
    { id: 'title', name: '稱號', rows: [title('稱號', titleId), title('第二稱號', optionTitleId)] },
    { id: 'relic', name: '遺物', rows: slots('遺物', [32, 33, 34, 35], relicList(gear, data), relicRow) },
    { id: 'echo', name: '回音石', rows: slots('回音石', [62, 63, 64], echoes, (e) => ({ pocket: e.pocket, itemId: e.itemId, name: e.level ? `Lv.${e.level}` : null, stats: statsOf([...e.effects, ...e.awakening.flatMap((a) => a.effects)]) })) },
    { id: 'ogham', name: '歐甘符文', rows: [1, 2, 3, 4, 5].map((slot) => {
      const o = oghams.find((x) => x.slot === slot);
      return o ? { label: `符文 ${slot}`, slot, kind: o.kind, name: o.name, stats: statsOf(o.effects), text: o.lines.join('、') } : empty(`符文 ${slot}`, { slot });
    }) },
    { id: 'aura', name: '威光・星塵', rows: [{ ...itemRow('威光', at(51), gear, data, unmet), ...(at(51)?.item.id === DAGDA.id ? { name: DAGDA.name, finalDamage: DAGDA.percent } : {}) }, itemRow('星塵', at(54), gear, data, unmet)] },
    { id: 'farm', name: '農場物品', rows: farmList(gear, data, manualFarm).map((r) => ({ label: farmLabel(r), covered: r.covered ?? false, key: r.key, itemId: r.itemId, ...plain(r) })) },
    { id: 'totem', name: '圖騰', rows: totemList(gear, data.names).map((r) => ({ label: '圖騰', itemId: r.itemId, ...plain(r) })) },
    { id: 'skill', name: '技能加成', rows: skillRows(gear, data) },
    { id: 'passive', name: '技能被動', rows: passiveList(gear, data, at(main)?.item.id).map((p) => ({ label: '技能', ...plain(p) })) },
    ...(conditions.length ? [{ id: 'condition', name: '活動增益', rows: conditions.map((r) => ({ label: r.label, ...plain(r), ...(r.finalDamage ? { finalDamage: r.finalDamage } : {}) })) }] : []),
    // The game text gives every attribute +1 per stage.
    ...(BLESSING_STAGES.includes(stage) ? [{ id: 'blessing', name: '布蘿妮的祝福', note: stageFrom, rows: [
      { label: stageFrom, name: `第 ${stage} 階`, stats: Object.fromEntries(['str', 'int', 'dex', 'will', 'luck'].map((k) => [k, stage])) }] }] : []),
    { id: 'talent', name: '才能等級加成', rows: [
      ...talentList(gear, data).map((t) => ({ label: `Lv.${t.level}`, ...plain(t) })),
      ...(master ? [{ label: '一代宗師', ...plain(master) }] : [])] },
    { id: 'arcana', name: '秘法等級加成', rows: arcanaRows(gear, data, sync) },
    { id: 'mastery', name: '武器傷害加成', rows: [{ label: '', name: '手上武器種類的傷害', stats: round(Object.fromEntries(Object.entries(mastery).filter(([, v]) => v))) }] },
    // Life, mana and stamina of eweca are worked out from its strength: an assumption.
    { id: 'eweca', name: '艾維卡', rows: [{ label: '', name: '艾維卡的月光', stats: statsOf(Object.entries(ewecaPart(gear)).map(([stat, value]) => ({ stat, value: value ?? 0 }))) }] },
  ];
  const total = (rows) => round(rows.reduce((sum, r) => {
    for (const [k, v] of Object.entries(r.stats)) sum[k] = (sum[k] ?? 0) + v;
    return sum;
  }, {}));
  const summed = (g) => {
    g.sum = total(g.rows);
    g.inBase = g.rows.some((r) => r.inBase);
    return g;
  };
  groups.forEach(summed);
  // Echo stone innate values and eweca meet the caps differently, so they go in apart from the other sources.
  const sources = total([
    ...groups.filter((g) => g.id !== 'echo' && g.id !== 'eweca').flatMap((g) => g.rows.filter((r) => !r.inBase)),
    { stats: statsOf(echoes.flatMap((e) => e.awakening.flatMap((a) => a.effects))) }]);
  // The client adds these to the window by itself, so the server sum lacks them (iruneko character-parameter.md).
  const inServer = { ...sources, attackMax: (sources.attackMax ?? 0) - mastery.attackMax, attackMin: (sources.attackMin ?? 0) - mastery.attackMin };
  const lacking = (list, stats) => { for (const { stat, value } of list) if (stats.includes(stat)) inServer[stat] -= value; };
  lacking([...(master?.effects ?? []), ...bullets], ['attackMax', 'attackMin']);
  lacking(egos.flatMap((e) => e.effects), ['attackMax', 'attackMin', ...ALCHEMY]);
  lacking(sets.flatMap((s) => s.effects), ['attackMax', 'magicAttack', ...ALCHEMY]);
  lacking([{ stat: 'attackMax', value: sync.attack }, ...ALCHEMY.map((stat) => ({ stat, value: sync.alchemy }))].filter((e) => e.value), ['attackMax', ...ALCHEMY]);
  const condition = statsOf(echoes.flatMap((e) => e.effects));
  // The game turns attribute totals into defence and magic on top of the server sum.
  const before = statTotals(gear, sources, { condition });
  const valueOf = (keys) => Object.fromEntries(keys.map((k) => [k, before[k].value]));
  const given = converted(before);
  const attack = attributeAttack(kind, valueOf(['str', 'int', 'dex', 'will', 'luck']), race);
  const balance = balanceBonus(before.dex.value);
  const crit = critFrom(before);
  const alchemy = alchemyShared(valueOf(['life', 'mana', 'stamina']), gear.panel?.limits, ewecaPart(gear), condition);
  groups.push(summed({ id: 'converted', name: '素質換算', rows: CONVERSIONS.filter(({ stat }) => given[stat])
    .map(({ stat, from }) => ({ label: labelOf(from), name: labelOf(stat), stats: { [stat]: given[stat] } }))
    .concat(
      attack ? ['attackMax', 'attackMin'].map((stat) => ({ label: attackFrom(kind, race), name: labelOf(stat), stats: round({ [stat]: attack[stat] }) })) : [],
      crit ? [{ label: '幸運＋意志', name: '暴擊率', stats: round({ critRate: crit }) }] : [],
      // The formula of the balance and the caps of the alchemy one are assumptions.
      balance ? [{ label: '敏捷', name: '平衡性', stats: { balance } }] : [],
      alchemy ? [{ label: '生命＋魔法＋耐力', name: '鍊金術傷害', stats: Object.fromEntries(ALCHEMY.map((stat) => [stat, alchemy])) }] : [],
      given.armorPierce !== undefined ? [pierceRow(gear)] : [],
    ) }));
  const all = total([{ stats: sources }, { stats: groups.at(-1).sum }]);
  const totals = statTotals(gear, all, { condition });
  const missing = (keys, known) => { if (known === null) for (const k of keys) totals[k].partial = ['未含素質換算', totals[k].partial].filter(Boolean).join('、'); };
  // A number the tables do not have is not 0: the totals it belongs to say so.
  const lacks = [...[main, ...offHeld].map(at).flatMap((e) => (e && ergEffects(e.item, data)?.lacks) ?? []),
    ...(sync.missing && current?.arcanaLevel ? (arcanaOf(classId).sync.kind === 'alchemy' ? ALCHEMY : ['attackMax']) : [])];
  for (const k of lacks) totals[k].partial = '缺遊戲資料';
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
  return { groups, totals, unclassified: rest, finalDamage, bullets: statsOf(bullets) };
}
