import { describe, it, expect, beforeEach } from 'vitest';
import { liveRewards, onPartyChest, onChestOpened, resetRewards, rewardsIn } from './rewardsStore';
import type { eventChestOpened, eventPartyChest } from '@/protocols';

const party = (n: number): eventPartyChest => ({
    EventId: 44, Id: '1', At: n, Members: [], Items: [{ ItemClass: n, Count: 1, Winner: '' }], Done: false,
}) as eventPartyChest;
const chest = (id: string, cls: number, At = 1): eventChestOpened => ({
    EventId: 43, Id: id, At, Items: [{ ItemClass: cls, Count: 1 }],
}) as eventChestOpened;

describe('rewardsStore', () => {
    beforeEach(resetRewards);
    it('keeps only the latest party state', () => {
        onPartyChest(party(1)); onPartyChest(party(2));
        expect(rewardsIn(liveRewards.value, 0, null).party?.Items[0].ItemClass).toBe(2);
    });
    it('keeps one chest per owner, latest wins', () => {
        onChestOpened(chest('a', 1)); onChestOpened(chest('b', 2)); onChestOpened(chest('a', 3));
        expect(rewardsIn(liveRewards.value, 0, null).chests.map(c => [c.Id, c.Items[0].ItemClass])).toEqual([['a', 3], ['b', 2]]);
    });
    it('resets', () => {
        onPartyChest(party(1)); onChestOpened(chest('a', 1));
        resetRewards();
        expect(liveRewards.value).toEqual({ parties: [], chests: [], runStart: null });
    });
    it('picks the rewards between a boss down and the next one', () => {
        onPartyChest(party(5)); onPartyChest(party(20)); onChestOpened(chest('a', 1, 6)); onChestOpened(chest('a', 2, 21));
        const first = rewardsIn(liveRewards.value, 4, 10);
        expect(first.party?.At).toBe(5);
        expect(first.chests.map(c => c.Items[0].ItemClass)).toEqual([1]);
        const second = rewardsIn(liveRewards.value, 10, null);
        expect(second.party?.At).toBe(20);
        expect(second.chests.map(c => c.Items[0].ItemClass)).toEqual([2]);
        expect(rewardsIn(liveRewards.value, 30, null)).toEqual({ party: null, chests: [] });
    });
});
