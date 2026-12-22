// equipStats.ts — equipment tab: worn-slot table and per-item stat contributions (pure functions).
import type { IndexItem } from './itemIndex';
import { parseItemMetadata } from './itemIndex';
import type { Tip } from './itemTooltip';

export type StatKey =
    | 'strMod' | 'dexMod' | 'intMod' | 'willMod' | 'luckMod'
    | 'lifeMax' | 'manaMax' | 'staminaMax'
    | 'attackMin' | 'attackMax' | 'critical' | 'balance'
    | 'defense' | 'protection' | 'magicAttack' | 'magicDefense' | 'magicProtection';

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

// Effect-line param codes verified against OptionList SetParamOnEquip.
const PARAM_TO_STAT: Record<number, StatKey> = {
    1: 'lifeMax', 3: 'manaMax', 16: 'attackMax', 19: 'critical', 20: 'protection',
    22: 'balance', 53: 'magicAttack', 54: 'magicProtection',
};

// Conditional effects, metalware and relic effects are not folded into stats.
export interface Contribution {
    stats: Partial<Record<StatKey, number>>;
}

export function contributionsOf(item: IndexItem, pocket: number): Contribution {
    const stats: Partial<Record<StatKey, number>> = {};
    const add = (key: StatKey, v: number | undefined) => {
        if (!v) return;
        stats[key] = (stats[key] ?? 0) + v;
    };

    const slot = EQUIP_SLOTS.find(s => s.pocket === pocket);
    add('defense', item.defense);
    add('protection', item.protection);
    if (slot?.group === 'weapon') {
        add('attackMin', item.attackMin);
        add('attackMax', item.attackMax);
        add('critical', item.critical);
        add('balance', item.balance);
    }

    const meta = parseItemMetadata(item.metadata);
    add('magicDefense', Number(meta.MDEF) || 0);
    add('magicProtection', Number(meta.MPROT) || 0);

    for (const e of [...(item.prefixEffects ?? []), ...(item.suffixEffects ?? []), ...(item.blessEffects ?? [])]) {
        const key = PARAM_TO_STAT[e.code];
        if (key && !e.condSkill) add(key, e.value);
    }
    return { stats };
}

/** What one worn-gear cell renders. */
export interface SlotEntry { item: IndexItem; name: string; brief: string; tip: Tip | null }
