// gearStats.ts — the 23 stat columns of the gear tab and the character's own values (pure).
import type { ownerPanel, panelParts } from '@/protocols';
import type { SourceGroup } from './gearSources';

export type GearStatKey =
    | 'attackMax' | 'attackMin' | 'magicAttack'
    | 'alchemyFire' | 'alchemyWater' | 'alchemyWind' | 'alchemyEarth'
    | 'critDamage' | 'extraDamage' | 'balance' | 'armorPierce'
    | 'str' | 'int' | 'dex' | 'will' | 'luck'
    | 'life' | 'mana' | 'stamina'
    | 'defense' | 'protection' | 'magicDefense' | 'magicProtection';

// Order and keys match the web page.
export const GEAR_COLUMNS: { key: GearStatKey; label: string; percent?: boolean }[] = [
    { key: 'attackMax', label: '最大傷害' },
    { key: 'attackMin', label: '最小傷害' },
    { key: 'magicAttack', label: '魔法攻擊力' },
    { key: 'alchemyFire', label: '鍊金術傷害（火）' },
    { key: 'alchemyWater', label: '鍊金術傷害（水）' },
    { key: 'alchemyWind', label: '鍊金術傷害（風）' },
    { key: 'alchemyEarth', label: '鍊金術傷害（土）' },
    { key: 'critDamage', label: '暴擊傷害', percent: true },
    { key: 'extraDamage', label: '額外傷害', percent: true },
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

const CAPPED = ['str', 'int', 'dex', 'will', 'luck'] as const;
// Without the character's own value these columns cannot be totalled at all.
const NEEDS_BASE: GearStatKey[] = [...CAPPED, 'life', 'mana', 'stamina'];

function baseValues(p: panelParts): Partial<Record<GearStatKey, number>> {
    return {
        str: p.str[0], int: p.int[0], dex: p.dex[0], will: p.will[0], luck: p.luck[0],
        life: p.base.life, mana: p.base.mana, stamina: p.base.stamina,
        attackMin: p.attackMin[0], attackMax: p.attackMax[0], balance: p.balance[0],
        defense: p.base.defense, protection: p.base.protection,
    };
}

/** Base values plus the readable sources; the server's own sums are not used. */
export function gearStats(panel: ownerPanel | null, groups: SourceGroup[]): Record<GearStatKey, number | null> {
    const base = panel?.parts ? baseValues(panel.parts) : {};
    const out = Object.fromEntries(GEAR_COLUMNS.map(({ key }) => {
        const added = groups.flatMap(g => g.total[key] ?? []);
        const unknown = groups.some(g => g.split.includes(key))
            || (NEEDS_BASE.includes(key) && base[key] === undefined)
            || (!base[key] && !added.length);
        return [key, unknown ? null : added.reduce((sum, v) => sum + v, base[key] ?? 0)];
    })) as Record<GearStatKey, number | null>;

    const limits = panel?.limits;
    if (limits) {
        const cap = (key: GearStatKey, max: number) => { if (out[key] !== null) out[key] = Math.min(out[key], max); };
        for (const key of CAPPED) cap(key, 1500 + limits[key]);
        cap('balance', 80 + limits.balance);
    }
    return out;
}

/** One decimal at most; a dash when unknown. */
export function fmtStat(v: number | null | undefined, percent?: boolean): string {
    if (v === null || v === undefined) return '—';
    return `${Math.round(v * 10) / 10}${percent ? '%' : ''}`;
}

/** The attack stats shown large for the current arcana (0 = none). */
export function bigStats(classId: number): GearStatKey[] {
    if (classId === 2 || classId === 3) return ['magicAttack'];
    if (classId === 8) return ['alchemyFire', 'alchemyWater', 'alchemyWind', 'alchemyEarth'];
    return ['attackMax', 'attackMin'];
}
