// totemStats.ts — the stats an activated totem adds (iruneko itemrecord-totem.md) and skill rank names.
import { parseItemMetadata, type IndexItem } from './itemIndex';
import type { GearStatKey } from './gearStats';

const ALCHEMY: GearStatKey[] = ['alchemyFire', 'alchemyWater', 'alchemyWind', 'alchemyEarth'];

const META_STATS: Record<string, GearStatKey[]> = {
    MDEF: ['magicDefense'], ISBLIFE: ['life'], ISBMANA: ['mana'], ISBSTAM: ['stamina'],
    ISBSTR: ['str'], ISBDEX: ['dex'], ISBINT: ['int'], ISBWILL: ['will'], ISBLUCK: ['luck'],
    ISBMAGICDMG: ['magicAttack'], IMITAAD: ALCHEMY, IMITBD: ['extraDamage'], IMITCD: ['critDamage'],
    // Enhanceable charms keep eight fixed slots.
    EHTOPT1: ['int'], EHTOPT2: ['str'], EHTOPT3: ['luck'], EHTOPT4: ['dex'],
    EHTOPT5: ['will'], EHTOPT6: ['life'], EHTOPT7: ['stamina'], EHTOPT8: ['mana'],
};

// Charm bonus option: id MIETBI, value MIETBV (iruneko amulet-enhance.md).
// Left out: ids without a column, and those that file marks 疑 or has not confirmed.
const CHARM_BONUS: Record<number, GearStatKey> = {
    10: 'defense', 11: 'attackMax', 12: 'attackMin', 13: 'magicAttack', 14: 'magicDefense',
    18: 'alchemyEarth', 39: 'balance', 59: 'extraDamage',
};

export function totemStats(item: IndexItem): Partial<Record<GearStatKey, number>> {
    const out: Partial<Record<GearStatKey, number>> = {};
    const add = (key: GearStatKey, v: number) => { if (v) out[key] = (out[key] ?? 0) + v; };
    // Max damage and defense are native item fields; everything else is metadata.
    add('attackMax', item.attackMax ?? 0);
    add('defense', item.defense ?? 0);
    const meta = parseItemMetadata(item.metadata);
    for (const [name, keys] of Object.entries(META_STATS)) {
        for (const key of keys) add(key, Number(meta[name]) || 0);
    }
    const bonus = CHARM_BONUS[Number(meta.MIETBI)];
    if (bonus) add(bonus, Number(meta.MIETBV) || 0);
    return out;
}

const RANK_LABELS = ['練習', 'F', 'E', 'D', 'C', 'B', 'A', '9', '8', '7', '6', '5', '4', '3', '2', '1', '1 段', '2 段', '3 段'];

/** Raw rank from the snapshot: 0 practice, 1-15 = F..1, 16-18 = 1-3 段. */
export function skillRankLabel(rank: number): string {
    return RANK_LABELS[rank] ?? `#${rank}`;
}
