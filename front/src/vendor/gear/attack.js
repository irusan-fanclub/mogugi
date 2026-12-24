// Damage, balance and alchemy the client adds from attributes. Read from Client.exe tw v175 (functions
// 0x140c2ee70, 0x140c30490, 0x140c34bd0, 0x140c2c1e0); fungarium moguforge/features/gear.md has the checks.

/** Attributes, minus 10 each: [[stats, divisor for max, divisor for min], ...]. */
const FORMULA = {
  dualGun: [[['str', 'int'], 4, 5]],
  shuriken: [[['will', 'str'], 4, 5]],
  range: [[['dex'], 2.5, 3.5]],
  chainBlade: [[['luck'], 4, 5], [['dex'], 2.5, 3.5]],
  knuckle: [[['will'], 3, 3.5]],
  handle: [[['str', 'dex'], 3.5, 5]],
  melee: [[['str'], 2.5, 3]],
};
FORMULA.lance = FORMULA.melee;
const LABEL = { str: '力量', int: '智力', dex: '敏捷', will: '意志', luck: '幸運' };

/** The attributes a kind of weapon uses, for the source table. */
export const attackFrom = (kind, race) => (kind === 'range' && race === 'giant' ? '力量' : FORMULA[kind].flatMap(([from]) => from.map((k) => LABEL[k])).join('＋'));

/** totals: { [attribute]: number | null }. Not rounded: the game drops the fraction only from the final damage. */
export function attributeAttack(kind, totals, race) {
  // Giants throw with strength, and without the minus 10.
  if (kind === 'range' && race === 'giant') return Number.isFinite(totals.str) ? { attackMax: totals.str / 3, attackMin: totals.str / 5 } : null;
  const out = { attackMax: 0, attackMin: 0 };
  for (const [from, max, min] of FORMULA[kind]) {
    if (!from.every((k) => Number.isFinite(totals[k]))) return null;
    const points = from.reduce((n, k) => n + totals[k] - 10, 0);
    out.attackMax += points / max;
    out.attackMin += points / min;
  }
  return out;
}

// Lances and handles share the melee value; knuckles have their own on top of it.
const MASTERY = { dualGun: ['dualGun'], shuriken: ['shuriken'], range: ['range', 'archeryTalent'], chainBlade: ['chainBlade'], knuckle: ['melee', 'knuckle'] };

/** The per-weapon damage the server sends: { kind: [min, max] }. */
export function masteryAttack(kind, weaponAttack) {
  const pairs = (MASTERY[kind] ?? ['melee']).map((k) => weaponAttack?.[k]).filter(Array.isArray);
  const add = (i) => pairs.reduce((n, p) => n + (Number.isFinite(p[i]) ? p[i] : 0), 0);
  return { attackMin: add(0), attackMax: add(1) };
}

// What the numbers of a kind come from: { skill, vars, codes }, each [min, max]. The larger of the reforges and the echo stone counts, and runes and the
// talents add. This gives the number of the server exactly, with nothing left over, for a gunslinger, a puppeteer with an echo stone (23002, 17: 26 + 17 = 43),
// an archer and a class with a melee weapon. No character with an echo stone for the dual gun (194, 195) was seen: that it works like the others is assumed. If it does not, the rest is not 0.
const WEAPON_SOURCES = {
  melee: { skill: 23002, vars: ['var1', 'var2'], codes: ['SkillVar1:23002', 'SkillVar2:23002'] },
  range: { skill: 21001, vars: ['var1', 'var2'], codes: ['SkillVar1:21001', 'SkillVar2:21001'] },
  dualGun: { skill: 54302, vars: ['var4', 'var5'], codes: ['dualgun_attack_min', 'dualgun_attack_max'] },
};
export const weaponSources = (kind) => WEAPON_SOURCES[(MASTERY[kind] ?? ['melee'])[0]] ?? null;

/**
 * What the arcana sync adds to the window. sync: of the arcana definition; kind, hand: of the held weapon; row: arcana_level of the current class. → { attack, alchemy, magic, missing }
 * The client (tw v176) adds the magic attack in 0x140c32310 and the melee damage in 0x140c2d230, so the sum of the server lacks both.
 */
export function syncBonus(sync, kind, row, hand = null) {
  const found = row?.[sync?.column];
  const fits = Boolean(sync) && [kind, 'alchemy', 'magic'].includes(sync.kind) && (!sync.hands || sync.hands.includes(hand));
  const value = (what) => (fits && sync.kind === what && Number.isFinite(found) ? found : 0);
  // Without the number in the tables the sync counts nothing, and the source table says so.
  return { attack: value(kind), alchemy: value('alchemy'), magic: value('magic'), missing: fits && !Number.isFinite(found) };
}

/** The part of the magic attack a sync level turns into damage, with the limit its text gives: a number, or null when the level or the weapon has none. */
export function magicShare(sync, row, hand, magicAttack) {
  const limit = sync?.share && sync.hands.includes(hand) && sync.share.text.exec(row?.description ?? '')?.[1];
  if (!limit || !Number.isFinite(row[sync.share.column]) || !Number.isFinite(magicAttack)) return null;
  return Math.min(Number(limit), magicAttack * row[sync.share.column] / 100);
}

export function balanceBonus(dex) {
  if (!Number.isFinite(dex)) return null;
  return Math.min(50, Math.trunc(12.59 * Math.log((Math.max(0, Math.trunc(dex - 10)) + 20.33) / 20.33)));
}

// 2500 and the eweca part come from two characters that both match; str could as well be dex, equal in both.
const POOL_CAP = 2500;

/**
 * What fire, water, wind and earth share. pools and limits: { life, mana, stamina }; null = something is unknown.
 * late: the part of the pools from echo stones, which is added after the cap. One character shows it.
 */
export function alchemyShared(pools, limits, eweca, late = {}) {
  const raise = ((eweca.str ?? 0) + 2 * (eweca.int ?? 0)) / 3;
  const parts = ['life', 'mana', 'stamina'].map((k) => (Number.isFinite(pools[k])
    ? Math.min(pools[k] - (late[k] ?? 0), POOL_CAP + (limits?.[k] ?? Infinity) + raise) + (late[k] ?? 0) : null));
  return parts.includes(null) ? null : Math.trunc(parts.reduce((a, b) => a + b, 0) / 15);
}
