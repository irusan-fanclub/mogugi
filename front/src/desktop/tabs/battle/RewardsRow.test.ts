// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import { mount } from '@vue/test-utils';
import RewardsRow from './RewardsRow.vue';
import { onChestOpened, onPartyChest, resetRewards } from '@/lib/rewardsStore';
import { itemNameMap } from '@/store';
import type { eventChestOpened, eventPartyChest } from '@/protocols';

const players = [
    { id: 'a', name: '甲' }, { id: 'b', name: '乙' }, { id: 'c', name: '丙' }, { id: 'd', name: '丁' },
];
const mk = (bossDown = false) => mount(RewardsRow, { props: { players, bossDown } });
const partyEv = {
    EventId: 44, Id: 'a', At: 1, Members: ['a', 'b', 'c', 'd'], Done: true,
    Items: [{ ItemClass: 100, Count: 3, Winner: '甲' }, { ItemClass: 101, Count: 1, Winner: '' }],
} as eventPartyChest;
const chestEv = (id: string) => ({
    EventId: 43, Id: id, At: 1, Items: [{ ItemClass: 100, Count: 1 }, { ItemClass: 2004, Count: 5000 }],
}) as eventChestOpened;

describe('RewardsRow', () => {
    beforeEach(() => { resetRewards(); itemNameMap.value = { 100: '證明', 101: '結晶', 2004: '支票' }; });
    it('is absent with no rewards and no down boss', () => {
        expect(mk().find('.rewards').exists()).toBe(false);
    });
    it('waits when the boss is down but nothing arrived', () => {
        expect(mk(true).text()).toContain('隊伍寶箱：等待中…');
    });
    it('collapsed shows icons and no winner names', () => {
        onPartyChest(partyEv);
        const w = mk();
        expect(w.text()).toContain('本場獎勵');
        expect(w.findAll('.item-icon')).toHaveLength(2);
        expect(w.text()).not.toContain('甲');
    });
    it('lists only party members by entity id', async () => {
        onPartyChest({ ...partyEv, Members: ['a', 'b'] } as eventPartyChest);
        const w = mount(RewardsRow, { props: { players: [...players, { id: 'z', name: '路人' }], bossDown: false } });
        await w.get('.head').trigger('click');
        expect(w.text()).toContain('0 / 2 人開了');
        expect(w.text()).not.toContain('路人');
    });
    it('expanded shows counts, winner and missing chests', async () => {
        onPartyChest(partyEv); onChestOpened(chestEv('a')); onChestOpened(chestEv('b'));
        const w = mk();
        await w.get('.head').trigger('click');
        expect(w.text()).toContain('2 / 4 人開了');
        expect(w.text().match(/還沒開箱/g)).toHaveLength(2);
        expect(w.text()).toContain('甲');
        expect(w.text()).toContain('支票');
        expect(w.text()).not.toContain('5000');
    });
});
