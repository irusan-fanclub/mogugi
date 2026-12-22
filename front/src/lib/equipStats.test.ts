// equipStats.test.ts — per-item stat contributions (vitest, pure logic).
import { describe, it, expect } from 'vitest';
import { contributionsOf, EQUIP_SLOTS } from './equipStats';
import type { IndexItem } from './itemIndex';

function item(partial: Partial<IndexItem>): IndexItem {
    return { id: 1, qty: 1, storage: 'inventory', container: 'equip', x: 0, y: 0, ...partial };
}

describe('EQUIP_SLOTS', () => {
    it('lists the 20 worn pockets once each', () => {
        const pockets = EQUIP_SLOTS.map(s => s.pocket).sort((a, b) => a - b);
        expect(pockets).toEqual([5, 6, 7, 8, 9, 10, 11, 13, 14, 16, 17, 32, 33, 34, 35, 51, 54, 62, 63, 64]);
    });
    it('labels the off hands: set I uses 14, set II uses 13', () => {
        const label = (p: number) => EQUIP_SLOTS.find(s => s.pocket === p)?.label;
        expect([10, 14, 11, 13].map(label)).toEqual(['主手', '副手', '背後主手', '背後副手']);
    });
});

describe('contributionsOf', () => {
    it('armour: defense/protection, magic def/prot from metadata, effect lines by param code', () => {
        const c = contributionsOf(item({
            id: 16009, defense: 1, protection: 2,
            suffixEffects: [{ code: 16, value: 5 }, { code: 19, value: 2 }],
            blessEffects: [{ code: 1, value: 20 }],
            metalware: [{ id: 4300106, level: 8 }],
            metadata: 'MDEF:f:3.5;MPROT:f:1.25;OWNER:s:x;',
        }), 6);
        expect(c.stats).toEqual({ defense: 1, protection: 2, magicDefense: 3.5, magicProtection: 1.25, attackMax: 5, critical: 2, lifeMax: 20 });
    });

    it('counts a weapon in either set; which set is active is the caller\'s choice', () => {
        const sword = item({ id: 40005, attackMin: 201, attackMax: 255, balance: 60, critical: 30, defense: 2 });
        for (const pocket of [10, 14, 11, 13]) {
            expect(contributionsOf(sword, pocket).stats).toEqual({ attackMin: 201, attackMax: 255, balance: 60, critical: 30, defense: 2 });
        }
    });

    it('conditional effect lines and unknown codes add nothing', () => {
        const c = contributionsOf(item({
            prefixEffects: [{ code: 16, value: 10, condSkill: 21001, condRank: 6 }, { code: 999, value: 3 }],
        }), 5);
        expect(c.stats).toEqual({});
    });

    it('relic effects add nothing', () => {
        const c = contributionsOf(item({ relicEffects: [{ code: 1, value: 50 }] }), 32);
        expect(c.stats).toEqual({});
    });

    it('zero fields do not create entries', () => {
        expect(contributionsOf(item({ defense: 0, protection: 0 }), 5).stats).toEqual({});
    });
});
