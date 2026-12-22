// equipStats.ts — equipment tab: the worn slots and what a cell renders (pure).
import type { IndexItem } from './itemIndex';
import type { Tip } from './itemTooltip';

export interface EquipSlot {
    pocket: number;
    label: string;
    group: 'armor' | 'weapon' | 'other';
}

// Display order: armour row, weapon row, then relics/威光/echo stones
// (pocket ids from iruneko knowledge/itemformat/pocket-id.csv).
export const EQUIP_SLOTS: EquipSlot[] = [
    { pocket: 8, label: '頭部', group: 'armor' },
    { pocket: 5, label: '衣服', group: 'armor' },
    { pocket: 6, label: '手部', group: 'armor' },
    { pocket: 7, label: '腳部', group: 'armor' },
    { pocket: 9, label: '長袍', group: 'armor' },
    { pocket: 16, label: '左邊飾品', group: 'armor' },
    { pocket: 17, label: '右邊飾品', group: 'armor' },
    { pocket: 10, label: '主手', group: 'weapon' },
    { pocket: 14, label: '副手', group: 'weapon' },
    { pocket: 11, label: '背後主手', group: 'weapon' },
    { pocket: 13, label: '背後副手', group: 'weapon' },
    { pocket: 32, label: '遺物 1', group: 'other' },
    { pocket: 33, label: '遺物 2', group: 'other' },
    { pocket: 34, label: '遺物 3', group: 'other' },
    { pocket: 35, label: '遺物 4', group: 'other' },
    { pocket: 51, label: '威光', group: 'other' },
    { pocket: 54, label: '星塵', group: 'other' },
    { pocket: 62, label: '回音石 1', group: 'other' },
    { pocket: 63, label: '回音石 2', group: 'other' },
    { pocket: 64, label: '回音石 3', group: 'other' },
];

/** What one worn-gear cell renders. */
export interface SlotEntry { item: IndexItem; name: string; brief: string; tip: Tip | null }
