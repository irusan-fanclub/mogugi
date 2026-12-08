import { describe, it, expect, beforeEach } from 'vitest';
import { liveRewards, onPartyChest, onChestOpened, resetRewards } from './rewardsStore';
import type { eventChestOpened, eventPartyChest } from '@/protocols';

const party = (n: number): eventPartyChest => ({
    EventId: 44, Id: '1', At: n, Members: [], Items: [{ ItemClass: n, Count: 1, Winner: '' }], Done: false,
}) as eventPartyChest;
const chest = (id: string, cls: number): eventChestOpened => ({
    EventId: 43, Id: id, At: 1, Items: [{ ItemClass: cls, Count: 1 }],
}) as eventChestOpened;

describe('rewardsStore', () => {
    beforeEach(resetRewards);
    it('keeps only the latest party state', () => {
        onPartyChest(party(1)); onPartyChest(party(2));
        expect(liveRewards.value.party?.Items[0].ItemClass).toBe(2);
    });
    it('keeps one chest per owner, latest wins', () => {
        onChestOpened(chest('a', 1)); onChestOpened(chest('b', 2)); onChestOpened(chest('a', 3));
        expect(liveRewards.value.chests.map(c => [c.Id, c.Items[0].ItemClass])).toEqual([['a', 3], ['b', 2]]);
    });
    it('resets', () => {
        onPartyChest(party(1)); onChestOpened(chest('a', 1));
        resetRewards();
        expect(liveRewards.value).toEqual({ party: null, chests: [] });
    });
});
