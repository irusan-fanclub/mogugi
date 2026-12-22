// equipStats.test.ts — the worn slots (vitest, pure logic).
import { describe, it, expect } from 'vitest';
import { EQUIP_SLOTS } from './equipStats';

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
