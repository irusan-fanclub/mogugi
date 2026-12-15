// rareDrops.ts — the 出寶 (S-grade drop) column of the records tab.
// The list lives in src/data/rareDrops.json: per dungeon code, an item class
// or an enchant id (any scroll granting it); "name" is only for reading.
import table from '@/data/rareDrops.json';
import type { BattleRow, RewardItem } from './battleFilter';

export type RareRule = { item?: number; enchant?: number; name?: string };

export const RARE_DROPS: Record<string, RareRule[]> = table;

export function isRareDrop(code: string, it: RewardItem): boolean {
    return (RARE_DROPS[code] ?? []).some(r => r.item !== undefined
        ? r.item === it.ItemClass
        : r.enchant !== undefined && r.enchant === it.Enchant);
}

/** The row's S-grade items, party chest first, then every personal chest. */
export function rareDropsOf(row: BattleRow): RewardItem[] {
    const r = row.rewards;
    if (!r) return [];
    const all = [...(r.PartyChest?.Items ?? []), ...(r.Chests ?? []).flatMap(c => c.Items)];
    return all.filter(it => isRareDrop(row.code, it));
}
