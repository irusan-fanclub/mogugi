// recordsItemFilter.ts — "only fights that dropped item X" filter of the records tab.
import { ref } from 'vue';
import type { BattleRow, RewardItem } from './battleFilter';

/** An item class; with enchant, only scrolls granting it. */
export type ItemPick = { itemClass: number; enchant?: number };

/** Set from the drops tab; null = no item filter. */
export const recordsItemFilter = ref<ItemPick | null>(null);

const matches = (i: RewardItem, p: ItemPick) =>
    i.ItemClass === p.itemClass && (p.enchant === undefined || i.Enchant === p.enchant);

/** True if any party or personal chest of the fight holds the item. */
export function rowHasItem(row: BattleRow, pick: ItemPick): boolean {
    const r = row.rewards;
    if (!r) return false;
    return !!r.PartyChest?.Items.some(i => matches(i, pick))
        || !!r.Chests?.some(c => c.Items.some(i => matches(i, pick)));
}
