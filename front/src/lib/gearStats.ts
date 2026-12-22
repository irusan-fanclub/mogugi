// gearStats.ts — the 23 stat columns of the gear tab and the character's own values (pure).
import type { ownerPanel } from '@/protocols';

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

/** Null where the panel carries nothing. Magic attack and the four defences are the equipment part only. */
export function gearStats(panel: ownerPanel | null): Record<GearStatKey, number | null> {
    const out = Object.fromEntries(GEAR_COLUMNS.map(c => [c.key, null])) as Record<GearStatKey, number | null>;
    if (!panel) return out;
    return Object.assign(out, {
        attackMax: panel.attackMax,
        attackMin: panel.attackMin,
        magicAttack: panel.magicAttackMod,
        balance: panel.balance,
        str: panel.str + panel.strMod,
        int: panel.int + panel.intMod,
        dex: panel.dex + panel.dexMod,
        will: panel.will + panel.willMod,
        luck: panel.luck + panel.luckMod,
        life: panel.lifeMax,
        mana: panel.manaMax,
        stamina: panel.staminaMax,
        defense: panel.defenseMod,
        protection: panel.protectionMod,
        magicDefense: panel.magicDefenseMod,
        magicProtection: panel.magicProtectionMod,
    });
}

/** The attack stats shown large for the current arcana (0 = none). */
export function bigStats(classId: number): GearStatKey[] {
    if (classId === 2 || classId === 3) return ['magicAttack'];
    if (classId === 8) return ['alchemyFire', 'alchemyWater', 'alchemyWind', 'alchemyEarth'];
    return ['attackMax', 'attackMin'];
}
