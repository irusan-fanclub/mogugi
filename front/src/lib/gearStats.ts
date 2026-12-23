// gearStats.ts — the 25 stat columns of the gear tab and how their values are shown (pure).
import { displayed } from '@/vendor/gear/info.js';

export type GearStatKey =
    | 'attackMax' | 'attackMin' | 'magicAttack'
    | 'alchemyFire' | 'alchemyWater' | 'alchemyWind' | 'alchemyEarth'
    | 'critRate' | 'critDamage' | 'extraDamage' | 'arcanaDamage' | 'balance' | 'armorPierce'
    | 'str' | 'int' | 'dex' | 'will' | 'luck'
    | 'life' | 'mana' | 'stamina'
    | 'defense' | 'protection' | 'magicDefense' | 'magicProtection';

// Order and keys match the module's STATS; the tab shows them grouped by columns.js.
export const GEAR_COLUMNS: { key: GearStatKey; label: string; percent?: boolean }[] = [
    { key: 'attackMax', label: '最大傷害' },
    { key: 'attackMin', label: '最小傷害' },
    { key: 'magicAttack', label: '魔法攻擊力' },
    { key: 'alchemyFire', label: '鍊金術傷害（火）' },
    { key: 'alchemyWater', label: '鍊金術傷害（水）' },
    { key: 'alchemyWind', label: '鍊金術傷害（風）' },
    { key: 'alchemyEarth', label: '鍊金術傷害（土）' },
    { key: 'critRate', label: '暴擊率', percent: true },
    { key: 'critDamage', label: '暴擊傷害', percent: true },
    { key: 'extraDamage', label: '額外傷害', percent: true },
    { key: 'arcanaDamage', label: '秘法額外傷害', percent: true },
    { key: 'balance', label: '平衡性', percent: true },
    { key: 'armorPierce', label: '防禦貫通' },
    { key: 'str', label: '力量' },
    { key: 'int', label: '智力' },
    { key: 'dex', label: '敏捷' },
    { key: 'will', label: '意志' },
    { key: 'luck', label: '幸運' },
    { key: 'life', label: '生命' },
    { key: 'mana', label: '魔法' },
    { key: 'stamina', label: '耐力' },
    { key: 'defense', label: '防禦' },
    { key: 'protection', label: '保護' },
    { key: 'magicDefense', label: '魔防' },
    { key: 'magicProtection', label: '魔保' },
];

/** As the game window shows it, percentages with at most one decimal; a dash when unknown. */
export function fmtStat(key: GearStatKey, v: number | null | undefined): string {
    if (v === null || v === undefined) return '—';
    const shown = displayed(key, v);
    return GEAR_COLUMNS.find(c => c.key === key)!.percent ? `${Math.round(shown * 10) / 10}%` : `${shown}`;
}

/** The stats in column order, then the cap of the critical rate; what formats as 0 is left out. */
export function statRows(stats: Partial<Record<GearStatKey, number>>, critCap?: number | null): { label: string; value: string }[] {
    const rows = GEAR_COLUMNS.flatMap(({ key, label }) => {
        const text = fmtStat(key, stats[key]);
        return text === '—' || text === '0' || text === '0%' ? [] : [{ label, value: text }];
    });
    return critCap ? [...rows, { label: '暴擊率上限', value: `${critCap}%` }] : rows;
}

/** The same as "label value" texts, for a summary on one line. */
export const statLines = (stats: Partial<Record<GearStatKey, number>>) => statRows(stats).map(r => `${r.label} ${r.value}`);
