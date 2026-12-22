import { describe, it, expect } from 'vitest';
import { GEAR_COLUMNS, bigStats, fmtStat, statLines } from './gearStats';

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

describe('fmtStat', () => {
    it('drops the decimals like the game', () => {
        expect([1710.5, 7088.6, -224.37, 0, -0.5].map(v => fmtStat('str', v))).toEqual(['1710', '7088', '-224', '0', '0']);
        expect(fmtStat('str', 0.7 + 0.2 + 0.1)).toBe('1');
    });
    it('keeps one decimal for the damage percentages; balance is whole', () => {
        expect([9.5, 9.54, -0.01].map(v => fmtStat('critDamage', v))).toEqual(['9.5%', '9.5%', '0%']);
        expect(fmtStat('balance', 80.9)).toBe('80%');
    });
    it('dashes unknowns', () => {
        expect([fmtStat('str', null), fmtStat('extraDamage', undefined)]).toEqual(['—', '—']);
    });
});

describe('statLines', () => {
    it('lists the stats in column order, without those that format as 0', () => {
        expect(statLines({ str: 34, attackMax: 72, dex: 0.4, critDamage: 0.04, extraDamage: 1.5 }))
            .toEqual(['最大傷害 72', '額外傷害 1.5%', '力量 34']);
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
