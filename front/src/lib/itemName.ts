import { enchantNameMap, itemNameMap } from '@/store';
import { stripId } from './entityView';

/** Player-facing item name: the map's trailing id dropped, never the raw id. */
export function itemName(cls: number): string {
    return stripId(itemNameMap.value[cls], '未知物品');
}

/** A chest item's name; an enchant scroll leads with the enchant it grants. */
export function rewardItemName(cls: number, enchant?: number): string {
    if (!enchant) return itemName(cls);
    return `${enchantNameMap.value[enchant] ?? `賦予 ${enchant}`} ${itemName(cls)}`;
}
