import { describe, it, expect } from 'vitest';
import type { ownerExtraSets, ownerProfile, ownerReads } from '@/protocols';
import { readItems, type ReadItemId } from './gearReads';

const profile = {
    titles: { titleId: 0, optionTitleId: 0 }, talent: { grandmasterTalentId: 255, ownedTitleIds: [] },
    multiClass: { currentClassId: 0, classes: [] }, ogham: [], skillRanks: {}, egoWeapons: [], blessing: 0,
} as unknown as ownerProfile;
const at = new Date(2026, 11, 24, 16, 6).getTime() / 1000;
const sets = (swap?: number): ownerExtraSets => ({ active: -1, sets: [{ index: 0, items: [{ slot: 5, eid: 'x', item: { id: 1 } as never }], ...(swap !== undefined && { swap }) }] });
const reads = (over: Partial<ownerReads> = {}): ownerReads =>
    ({ replay: false, character: { at }, extraSets: { at }, ticks: { at }, circles: { at }, farm: { at }, ...over });
const base = {
    profile, totems: [], conditions: [], extraSets: sets(1), reads: reads(),
    magicCircles: { at, sets: [[{ ability: 0, level: 0 }, null, null]] },
    farm: { recorded: true, count: 1, at, items: [{ facilityId: 1, metadata: '' }] },
};
type Input = Parameters<typeof readItems>[0];
const one = (id: ReadItemId, over: Partial<Input> = {}) => {
    const { state, text, lacking } = readItems({ ...base, ...over }).find(i => i.id === id)!;
    return [state, text, ...lacking];
};
const FAILED = '這一版 mogugi 讀不到';

describe('readItems', () => {
    it('tells when each was read', () => {
        for (const id of ['character', 'extraSets', 'ticks', 'circles', 'farm'] as const) {
            expect(one(id)).toEqual(['read', '已讀到（12/24 16:06）']);
        }
    });
    it('tells read and none from not read', () => {
        const empty: ownerExtraSets = { active: -1, sets: [{ index: 0, items: [], swap: 511 }] };
        expect(one('extraSets', { extraSets: empty })).toEqual(['none', '沒有內容（12/24 16:06）']);
        expect(one('ticks', { extraSets: empty, reads: reads({ ticks: null }) })).toEqual(['none', '不需要']);
        expect(one('ticks', { extraSets: sets() })).toEqual(['none', '沒有設定（12/24 16:06）']);
        expect(one('circles', { magicCircles: { at, sets: [[null, null, null]] } })).toEqual(['none', '沒有設定（12/24 16:06）']);
        expect(one('farm', { farm: { recorded: true, count: 0, at, items: [] } })).toEqual(['none', '沒有物品（12/24 16:06）']);
        // No totems and no stardust ask for nothing.
        expect(one('character', { profile: { ...profile, stardust: { grade: 0, levels: [], shapes: [] } } as never })[0]).toBe('read');
    });
    it('names what this version cannot read', () => {
        expect(one('character', { reads: reads({ character: { at, failed: true } }) })).toEqual(['failed', FAILED, '角色與裝備']);
        expect(one('character', { profile: { ...profile, talent: null }, totems: null })).toEqual(['failed', `${FAILED}：才能、圖騰`, '才能', '圖騰']);
        expect(one('extraSets', { reads: reads({ extraSets: { at, failed: true } }) })).toEqual(['failed', `${FAILED}使用中的組別`, '額外裝備欄使用中的組別']);
        expect(one('extraSets', { extraSets: { active: null, sets: [] }, reads: reads({ extraSets: { at, failed: true } }) })).toEqual(['failed', FAILED, '額外裝備欄']);
        expect(one('ticks', { extraSets: sets(), reads: reads({ ticks: { at, failed: true } }) })).toEqual(['failed', FAILED, '替換勾選']);
        expect(one('circles', { magicCircles: null, reads: reads({ circles: { at, failed: true } }) })).toEqual(['failed', FAILED, '魔法陣']);
        expect(one('farm', { farm: null, reads: reads({ farm: { at: 0, failed: true } }) })).toEqual(['failed', FAILED, '農場物品']);
        expect(one('farm', { reads: reads({ farm: { at, failed: true } }) })).toEqual(['failed', `${FAILED}新的紀錄，先用 12/24 16:06 的`]);
    });
    it('is all missing before a snapshot, and goes by the data without the states', () => {
        const nothing = { profile: null, totems: null, magicCircles: null, farm: null, conditions: null, extraSets: null, reads: null };
        expect(readItems(nothing).map(i => i.state)).toEqual(Array(5).fill('missing'));
        expect(readItems({ ...base, reads: null }).map(i => i.text))
            .toEqual(['已讀到', '已讀到', '已讀到', '已讀到（12/24 16:06）', '已讀到（12/24 16:06）']);
    });
});
