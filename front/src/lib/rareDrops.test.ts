import { describe, it, expect } from 'vitest';
import { RARE_DROPS, isRareDrop, rareDropsOf } from './rareDrops';
import type { BattleRow } from './battleFilter';

const row = (code: string, rewards: BattleRow['rewards']): BattleRow => ({
    key: 'k', file: 'f', code, tier: '', player: '甲', startedAtLocal: '', sizeBytes: 0, sortTime: 0, rewards,
});

describe('rareDrops', () => {
    it('gives every rule exactly one of item / enchant / anyEnchant', () => {
        for (const rules of Object.values(RARE_DROPS)) {
            for (const r of rules) {
                expect([r.item !== undefined, r.enchant !== undefined, r.anyEnchant === true].filter(Boolean)).toHaveLength(1);
            }
        }
    });
    it('布里萊赫 counts every enchant scroll and its listed items', () => {
        expect(isRareDrop('brileith', { ItemClass: 62059, Count: 1, Enchant: 20850 })).toBe(true);
        expect(isRareDrop('brileith', { ItemClass: 62005, Count: 1, Enchant: 31523 })).toBe(true);
        expect(isRareDrop('brileith', { ItemClass: 62059, Count: 1 })).toBe(false);
        expect(isRareDrop('brileith', { ItemClass: 62059, Count: 1, Enchant: 0 })).toBe(false);
        expect(isRareDrop('brileith', { ItemClass: 5100303, Count: 1 })).toBe(true);
        expect(isRareDrop('brileith', { ItemClass: 4130571, Count: 1 })).toBe(true);
        expect(isRareDrop('brileith_practice', { ItemClass: 62059, Count: 1, Enchant: 20850 })).toBe(false);
    });
    it('格倫貝爾納 and the 困難模式 dungeons have their own lists', () => {
        expect(isRareDrop('glenn_bearna', { ItemClass: 3160099, Count: 1 })).toBe(true);
        expect(isRareDrop('glenn_bearna', { ItemClass: 5030738, Count: 1 })).toBe(true);
        expect(isRareDrop('glenn_bearna', { ItemClass: 62059, Count: 1, Enchant: 31696 })).toBe(true);
        expect(isRareDrop('glenn_bearna', { ItemClass: 62059, Count: 1, Enchant: 31523 })).toBe(false);
        for (const code of ['alby_high_hard', 'ciar_high_hard', 'runda_high_hard']) {
            expect(isRareDrop(code, { ItemClass: 64635, Count: 1 })).toBe(true);
        }
        expect(isRareDrop('brileith', { ItemClass: 64635, Count: 1 })).toBe(false);
    });
    it('matches items by class and scrolls by enchant, per dungeon', () => {
        expect(isRareDrop('brileith', { ItemClass: 5040788, Count: 1 })).toBe(true);
        expect(isRareDrop('crombas', { ItemClass: 5040788, Count: 1 })).toBe(false);
        expect(isRareDrop('crombas', { ItemClass: 62059, Count: 1, Enchant: 31523 })).toBe(true);
        expect(isRareDrop('crombas', { ItemClass: 62059, Count: 1, Enchant: 20850 })).toBe(false);
        expect(isRareDrop('crombas', { ItemClass: 62059, Count: 1 })).toBe(false);
        expect(isRareDrop('training', { ItemClass: 5040788, Count: 1 })).toBe(false);
    });
    it('collects party and personal chest items', () => {
        const r = row('crombas', {
            PartyChest: { Members: [], Items: [{ ItemClass: 5100057, Count: 1, Winner: '甲' }] },
            Chests: [
                { Owner: '1', OwnerName: '甲', Items: [{ ItemClass: 2004, Count: 1 }, { ItemClass: 62059, Count: 1, Enchant: 31524 }] },
                { Owner: '2', OwnerName: '乙', Items: [{ ItemClass: 62059, Count: 1, Enchant: 20850 }] },
            ],
        });
        expect(rareDropsOf(r).map(i => i.Enchant ?? i.ItemClass)).toEqual([5100057, 31524]);
        expect(rareDropsOf(row('crombas', undefined))).toEqual([]);
    });
});
