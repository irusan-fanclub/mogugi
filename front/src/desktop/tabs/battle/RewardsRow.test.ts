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
const fighters = ['a', 'b', 'c', 'd'];
const props = (o: object = {}) => ({ players, fighters, from: 1, to: null, waiting: false, ...o });
const mk = (waiting = false) => mount(RewardsRow, { props: props({ waiting }) });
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
        expect(w.find('.mdi-treasure-chest').attributes('title')).toBe('本場獎勵');
        expect(w.find('.mdi-chevron-right').exists()).toBe(true);
        expect(w.findAll('.item-icon')).toHaveLength(2);
        expect(w.text()).not.toContain('甲');
    });
    it('lists only party members by entity id', async () => {
        onPartyChest({ ...partyEv, Members: ['a', 'b'] } as eventPartyChest);
        onChestOpened(chestEv('a'));
        const w = mount(RewardsRow, { props: props({ players: [...players, { id: 'z', name: '路人' }] }) });
        await w.get('.head').trigger('click');
        expect(w.text()).toContain('1 / 2 人開了');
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
    it('without a party chest lists the fighters, not every player seen', async () => {
        onChestOpened(chestEv('z'));
        const w = mount(RewardsRow, { props: props({
            players: [...players, { id: 'y', name: '路人甲' }, { id: 'z', name: '路人乙' }], fighters: ['a', 'b'], waiting: true,
        }) });
        await w.get('.head').trigger('click');
        expect(w.text()).toContain('1 / 3 人開了');
        expect(w.text()).not.toContain('路人甲');
        expect(w.text()).toContain('路人乙');
    });
    it('shows only the rewards between this boss down and the next', () => {
        onPartyChest({ ...partyEv, At: 5 } as eventPartyChest);
        onPartyChest({ ...partyEv, At: 20, Items: [{ ItemClass: 101, Count: 1, Winner: '' }] } as eventPartyChest);
        expect(mount(RewardsRow, { props: props({ from: 4, to: 10 }) }).findAll('.item-icon')).toHaveLength(2);
        expect(mount(RewardsRow, { props: props({ from: 10, to: null }) }).findAll('.item-icon')).toHaveLength(1);
        expect(mount(RewardsRow, { props: props({ from: 30, to: null }) }).find('.rewards').exists()).toBe(false);
        expect(mount(RewardsRow, { props: props({ from: null }) }).find('.rewards').exists()).toBe(false);
    });
    it('expanded lists each party item with who got it', async () => {
        onPartyChest(partyEv);
        const w = mk();
        await w.get('.head').trigger('click');
        const rows = w.findAll('[data-party-item]').map(r => r.text());
        expect(rows).toEqual(['3證明甲', '結晶沒人拿']);
        expect(w.find('.mdi-chevron-down').exists()).toBe(true);
    });
    it('an unassigned item reads 分配中 until the chest is done', async () => {
        onPartyChest({ ...partyEv, Done: false } as eventPartyChest);
        const w = mk();
        await w.get('.head').trigger('click');
        expect(w.findAll('[data-party-item]')[1].text()).toContain('分配中');
    });
    it('collapsed sums personal chests by item and leaves cheques out', () => {
        onChestOpened(chestEv('a')); onChestOpened(chestEv('b'));
        const icons = mk().findAll('[data-personal-icons] .item-icon');
        expect(icons).toHaveLength(1);
        expect(icons[0].text()).toContain('2');
    });
    it('hides the personal chest section when nobody opened one', async () => {
        onPartyChest(partyEv);
        const w = mk();
        await w.get('.head').trigger('click');
        expect(w.text()).not.toContain('個人寶箱');
        expect(w.text()).not.toContain('還沒開箱');
    });
});
