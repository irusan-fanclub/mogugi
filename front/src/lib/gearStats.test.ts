import { describe, it, expect } from 'vitest';
import { GEAR_COLUMNS, bigStats, gearStats } from './gearStats';
import type { ownerPanel } from '@/protocols';

const panel = {
    level: 200, str: 100, strMod: 10, dex: 90, dexMod: 9, int: 80, intMod: 8, will: 70, willMod: 7, luck: 60, luckMod: 6,
    life: 1, lifeMax: 500, lifeMaxMod: 50, mana: 2, manaMax: 400, stamina: 3, staminaMax: 300,
    attackMin: 111, attackMax: 222, balance: 80, critical: 30, magicAttackMod: 33, defenseMod: 44, protectionMod: 55,
    magicDefenseMod: 66, magicProtectionMod: 0,
} as ownerPanel;

describe('GEAR_COLUMNS', () => {
    it('lists the 23 columns in the web page order', () => {
        expect(GEAR_COLUMNS.map(c => c.key)).toEqual([
            'attackMax', 'attackMin', 'magicAttack', 'alchemyFire', 'alchemyWater', 'alchemyWind', 'alchemyEarth',
            'critDamage', 'extraDamage', 'balance', 'armorPierce', 'str', 'int', 'dex', 'will', 'luck',
            'life', 'mana', 'stamina', 'defense', 'protection', 'magicDefense', 'magicProtection',
        ]);
        expect(GEAR_COLUMNS.filter(c => c.percent).map(c => c.key)).toEqual(['critDamage', 'extraDamage', 'balance']);
    });
});

describe('gearStats', () => {
    it('is all null without a panel, with every column present', () => {
        const s = gearStats(null);
        expect(Object.keys(s)).toEqual(GEAR_COLUMNS.map(c => c.key));
        expect(Object.values(s).every(v => v === null)).toBe(true);
    });
    it('adds base and bonus for the five stats and uses the caps for life, mana and stamina', () => {
        expect(gearStats(panel)).toMatchObject({
            str: 110, dex: 99, int: 88, will: 77, luck: 66, life: 500, mana: 400, stamina: 300,
            attackMin: 111, attackMax: 222, balance: 80, magicAttack: 33, defense: 44, protection: 55,
            magicDefense: 66, magicProtection: 0,
        });
    });
    it('leaves what the panel does not carry unknown', () => {
        const s = gearStats(panel);
        for (const k of ['critDamage', 'extraDamage', 'armorPierce', 'alchemyFire', 'alchemyWater', 'alchemyWind', 'alchemyEarth'] as const) {
            expect(s[k]).toBeNull();
        }
    });
});

describe('bigStats', () => {
    it('follows the arcana', () => {
        expect(bigStats(2)).toEqual(['magicAttack']);
        expect(bigStats(3)).toEqual(['magicAttack']);
        expect(bigStats(8)).toEqual(['alchemyFire', 'alchemyWater', 'alchemyWind', 'alchemyEarth']);
        expect(bigStats(7)).toEqual(['attackMax', 'attackMin']);
        expect(bigStats(0)).toEqual(['attackMax', 'attackMin']);
    });
});
