// gearSources.ts — where each stat comes from, grouped like the web page (pure).
import type { ownerProfile, panelParts } from '@/protocols';
import type { IndexItem } from './itemIndex';
import { contributionsOf, type SlotEntry, type StatKey } from './equipStats';
import { slotLabel, WEAPON_POCKETS } from './equipBoard';
import { OGHAM_RUNE_NAMES } from './gearNames.gen';
import { totemStats } from './totemStats';
import { EWECA_ID, type GearStatKey } from './gearStats';

/** `p:<pocket>`, `ogham:<1-5>`, `farm`, `totem:<eid>`, `skill`, `talent`, `arcana`, `eweca`. */
export type SourceId = string;
type Stats = Partial<Record<GearStatKey, number>>;
export type OwnerRune = NonNullable<ownerProfile['ogham']>[number];
/** `read` is set on the Eweca row only: its source may be unread or all zero. */
export interface SourceRow { id: SourceId; slot: string; name: string | null; stats: Stats; read?: boolean }
/** `split` lists the stats both hands carry, which therefore have no total. */
export interface SourceGroup { id: string; label: string; rows: SourceRow[]; total: Stats; split: GearStatKey[] }

/** Sources whose bonus the character's base values already contain. */
export const IN_BASE_IDS: SourceId[] = ['skill', 'arcana'];
export const IN_BASE_LABEL = '已含在基礎素質';
export const PACKET_LABEL = '由封包帶入';

// Item stats without a column (critical) are not shown.
const COLUMN_OF: Partial<Record<StatKey, GearStatKey>> = {
    strMod: 'str', dexMod: 'dex', intMod: 'int', willMod: 'will', luckMod: 'luck',
    lifeMax: 'life', manaMax: 'mana', staminaMax: 'stamina',
    attackMin: 'attackMin', attackMax: 'attackMax', balance: 'balance', magicAttack: 'magicAttack',
    defense: 'defense', protection: 'protection', magicDefense: 'magicDefense', magicProtection: 'magicProtection',
};

const ARMOR_POCKETS = [8, 5, 6, 7, 9, 16, 17];
const RELIC_POCKETS = [32, 33, 34, 35];
const ECHO_POCKETS = [62, 63, 64];
const AURA_POCKETS = [51, 54];
const RUNE_SLOTS = [1, 2, 3, 4, 5];
// Weapon damage and balance do not add up between hands.
const PER_HAND: GearStatKey[] = ['attackMin', 'attackMax', 'balance'];

function itemStats(item: IndexItem, pocket: number): Stats {
    const out: Stats = {};
    for (const [key, v] of Object.entries(contributionsOf(item, pocket).stats) as [StatKey, number][]) {
        const column = COLUMN_OF[key];
        if (column && v) out[column] = v;
    }
    return out;
}

function total(rows: SourceRow[]): Stats {
    const out: Stats = {};
    for (const row of rows) {
        for (const [k, v] of Object.entries(row.stats) as [GearStatKey, number][]) out[k] = (out[k] ?? 0) + v;
    }
    for (const k of Object.keys(out) as GearStatKey[]) if (!out[k]) delete out[k];
    return out;
}

export function buildSources(i: {
    entries: Map<number, SlotEntry>;
    set: 0 | 1;
    totems: { eid: string; name: string; item: IndexItem }[];
    runes: OwnerRune[] | null;
    parts?: panelParts | null;
}): SourceGroup[] {
    const worn = (pocket: number, slot = slotLabel(pocket)): SourceRow => {
        const e = i.entries.get(pocket);
        return { id: `p:${pocket}`, slot, name: e?.name ?? null, stats: e ? itemStats(e.item, pocket) : {} };
    };
    const group = (id: string, label: string, rows: SourceRow[]): SourceGroup => {
        const sum = total(rows);
        const split = id === 'weapon' ? PER_HAND.filter(k => rows.filter(r => r.stats[k]).length > 1) : [];
        for (const k of split) delete sum[k];
        return { id, label, rows, total: sum, split };
    };
    // A source mogugi has no data for still gets its row.
    const unread = (id: string, label: string) => group(id, label, [{ id, slot: label, name: null, stats: {} }]);

    const runes = RUNE_SLOTS.map((n): SourceRow => {
        const rune = i.runes?.find(r => r.slot === n);
        const name = rune ? (OGHAM_RUNE_NAMES[rune.kind] ?? `#${rune.kind}`) : null;
        return { id: `ogham:${n}`, slot: `歐甘符文 ${n}`, name, stats: {} };
    });
    const totems = i.totems
        .map((t): SourceRow => ({ id: `totem:${t.eid}`, slot: '圖騰', name: t.name, stats: totemStats(t.item) }))
        .filter(row => Object.keys(row.stats).length);

    // Element 4 of each of the five stats is its Eweca bonus.
    const eweca: SourceRow = {
        id: EWECA_ID, slot: '艾維卡加成', name: null, read: !!i.parts,
        stats: Object.fromEntries((['str', 'int', 'dex', 'will', 'luck'] as const)
            .flatMap(k => i.parts?.[k][4] ? [[k, i.parts[k][4]]] : [])),
    };

    return [
        group('weapon', '武器', [worn(WEAPON_POCKETS.wl[i.set], '主手'), worn(WEAPON_POCKETS.wr[i.set], '副手')]),
        group('armor', '防具・飾品', ARMOR_POCKETS.map(p => worn(p))),
        group('relic', '遺物', RELIC_POCKETS.map(p => worn(p))),
        group('echo', '回音石', ECHO_POCKETS.map(p => worn(p))),
        group('ogham', '歐甘符文', runes),
        group('aura', '威光・星塵', AURA_POCKETS.map(p => worn(p))),
        unread('farm', '農場物品'),
        group('totem', '圖騰', totems),
        unread('skill', '技能加成'),
        unread('talent', '才能等級加成'),
        unread('arcana', '秘法等級加成'),
        group(EWECA_ID, eweca.slot, [eweca]),
    ];
}
