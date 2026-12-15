// @vitest-environment happy-dom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { mount, flushPromises, VueWrapper } from '@vue/test-utils';
import DropsTab from './DropsTab.vue';
import { LICENSE_GUARD_KEY, SESSION_KEY, TAB_SWITCH_KEY } from '../../session';
import type { BattleRecord } from '@/lib/battleFilter';
import { recordsItemFilter } from '@/lib/recordsItemFilter';

const rec = (file: string, rewards?: object): BattleRecord => ({
    file, code: 'NTD', tier: '', player: '我', startedAtLocal: '2026-12-01T10:00:00+08:00', sizeBytes: 1,
    fights: [{
        stage: 's', bossRace: 1, bossName: 'B', fightStartAt: 100, fightEndAt: 160, durationSec: 60,
        partySize: 1, players: [], rewards,
    } as never],
});
const DATA = [
    rec('a', {
        PartyChest: { Members: ['1'], Items: [{ ItemClass: 7, Count: 2, Winner: '我' }] },
        Chests: [{ Owner: '1', OwnerName: '我', Items: [{ ItemClass: 9, Count: 1 }] }],
    }),
    rec('b'),
];
const switchTab = vi.fn();
let w: VueWrapper | null = null;

beforeEach(() => {
    recordsItemFilter.value = null;
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ battles: DATA }))));
    w = mount(DropsTab, {
        attachTo: document.body,
        global: { provide: {
            [SESSION_KEY as symbol]: () => ({}),
            [LICENSE_GUARD_KEY as symbol]: () => false,
            [TAB_SWITCH_KEY as symbol]: switchTab,
        } },
    });
});
afterEach(() => {
    w?.unmount(); w = null; document.body.innerHTML = '';
    switchTab.mockClear(); vi.unstubAllGlobals();
});

describe('DropsTab', () => {
    it('renders the stat tiles', async () => {
        await flushPromises();
        expect(document.querySelector('[data-stat="runs"]')!.textContent).toContain('1'); // 'b' has no rewards
        expect(document.querySelector('[data-stat="party"]')!.textContent).toContain('1');
        expect(document.querySelector('[data-stat="chests"]')!.textContent).toContain('1');
        expect(document.querySelectorAll('[data-drop-line]').length).toBe(2);
    });

    it('clicking a line sets the filter and switches to records', async () => {
        await flushPromises();
        document.querySelectorAll<HTMLElement>('[data-drop-line]')[1].click();
        expect(recordsItemFilter.value).toEqual({ itemClass: 9 });
        expect(switchTab).toHaveBeenCalledWith('records');
    });

    it('the refresh button fetches battles again', async () => {
        await flushPromises();
        const more = [...DATA, rec('c', { Chests: [{ Owner: '1', OwnerName: '我', Items: [{ ItemClass: 9, Count: 1 }] }] })];
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ battles: more }))));
        document.querySelector<HTMLElement>('[data-refresh]')!.click();
        await flushPromises();
        expect(document.querySelector('[data-stat="runs"]')!.textContent).toContain('2');
    });
});
