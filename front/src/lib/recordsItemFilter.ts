// recordsItemFilter.ts — "only fights that dropped item X" filter of the records tab.
import { ref } from 'vue';
import type { BattleRow } from './battleFilter';

/** Set from the drops tab; null = no item filter. */
export const recordsItemFilter = ref<number | null>(null);

/** True if any party or personal chest of the fight holds the item class. */
export function rowHasItem(row: BattleRow, itemClass: number): boolean {
    const r = row.rewards;
    if (!r) return false;
    return !!r.PartyChest?.Items.some(i => i.ItemClass === itemClass)
        || !!r.Chests?.some(c => c.Items.some(i => i.ItemClass === itemClass));
}
