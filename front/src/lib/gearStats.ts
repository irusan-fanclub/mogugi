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

/** The source and group id of the Eweca bonus, which the five-stat cap treats apart. */
export const EWECA_ID = 'eweca';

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

/** Base plus readable sources per column, before the caps. */
function sumUp(panel: ownerPanel | null, groups: SourceGroup[]) {
    const base = panel?.parts ? baseValues(panel.parts) : {};
    return GEAR_COLUMNS.map(({ key }) => {
        const added = groups.flatMap(g => g.total[key] ?? []);
        return {
            key,
            value: added.reduce((sum, v) => sum + v, base[key] ?? 0),
            // Two weapons carry it, so there is no single total.
            split: groups.some(g => g.split.includes(key)),
            unknown: (NEEDS_BASE.includes(key) && base[key] === undefined) || (!base[key] && !added.length),
        };
    });
}

const byColumn = (entries: [GearStatKey, number | null][]) =>
    Object.fromEntries(entries) as Record<GearStatKey, number | null>;

/** Base values plus the readable sources; the server's own sums are not used. */
export function gearStats(panel: ownerPanel | null, groups: SourceGroup[]): Record<GearStatKey, number | null> {
    const out = byColumn(sumUp(panel, groups).map(c => [c.key, c.split || c.unknown ? null : c.value]));

    const limits = panel?.limits;
    if (limits) {
        // Eweca goes on top of the capped rest and may pass the limit by 300.
        const cap = (key: GearStatKey, max: number, eweca = 0, over = 0) => {
            if (out[key] !== null) out[key] = Math.min(Math.min(out[key] - eweca, max) + eweca, max + over);
        };
        const eweca = groups.find(g => g.id === EWECA_ID)?.total;
        for (const key of CAPPED) cap(key, 1500 + limits[key], eweca?.[key], 300);
        cap('balance', 80 + limits.balance);
    }
    return out;
}

/** The game's own totals, for the columns it sends one. */
function serverTotals(panel: ownerPanel): Partial<Record<GearStatKey, number>> {
    const p = panel.parts;
    if (!p) return {};
    const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
    // Older recordings lack these, and one half alone is not a total.
    const optional = (values?: number[]) => values && sum(values);
    return {
        str: sum(p.str), int: sum(p.int), dex: sum(p.dex), will: sum(p.will), luck: sum(p.luck),
        attackMin: sum(p.attackMin), attackMax: sum(p.attackMax), balance: sum(p.balance),
        // The max values already contain their mods.
        life: panel.lifeMax,
        mana: panel.manaMax,
        stamina: panel.staminaMax,
        magicAttack: panel.magicAttackMod,
        defense: optional(p.defense),
        protection: optional(p.protection),
        magicDefense: optional(p.magicDefense),
        magicProtection: optional(p.magicProtection),
    };
}

/** What the server total holds beyond base and readable sources, before the caps. */
export function unsortedStats(panel: ownerPanel | null, groups: SourceGroup[]): Record<GearStatKey, number | null> {
    const server = panel ? serverTotals(panel) : {};
    return byColumn(sumUp(panel, groups).map(c => {
        const total = server[c.key];
        return [c.key, total === undefined || c.split ? null : total - c.value];
    }));
}

/** Whole numbers like the game, one decimal for percents; a dash when unknown. */
export function fmtStat(v: number | null | undefined, percent?: boolean): string {
    if (v === null || v === undefined) return '—';
    if (percent) return `${Math.round(v * 10) / 10}%`;
    // toFixed first: a float sum of 0.999999999 is 1, not 0.
    return `${Math.trunc(Number(v.toFixed(6)))}`;
}

/** The attack stats shown large for the current arcana (0 = none). */
export function bigStats(classId: number): GearStatKey[] {
    if (classId === 2 || classId === 3) return ['magicAttack'];
    if (classId === 8) return ['alchemyFire', 'alchemyWater', 'alchemyWind', 'alchemyEarth'];
    return ['attackMax', 'attackMin'];
}
