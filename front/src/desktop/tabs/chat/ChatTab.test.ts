// @vitest-environment happy-dom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import { mount, flushPromises, VueWrapper } from '@vue/test-utils';
import type { eventGameMessage, sourceState } from '@/protocols';

const api = vi.hoisted(() => ({
    getChatDays: vi.fn(), getChatDay: vi.fn(), searchChat: vi.fn(),
}));
vi.mock('@/lib/chatApi', () => api);
vi.mock('@/lib/dropsApi', () => ({
    getDrops: vi.fn().mockResolvedValue({ enabled: false, lastCount: 0, lastAtMs: 0 }),
    putDrops: vi.fn(),
}));
const settings = vi.hoisted(() => ({ saveSetting: vi.fn() }));
vi.mock('@/lib/settingsStorage', () => ({
    loadSetting: (_k: string, fallback: unknown) => fallback,
    saveSetting: settings.saveSetting,
}));

import ChatTab from './ChatTab.vue';
import { clearGameMessages, liveGameMessages, localDate } from '@/lib/chatStore';
import { LICENSE_GUARD_KEY, SESSION_KEY } from '../../session';

const NOW = Date.now();
const TODAY = localDate(NOW / 1000);
const DAY_MS = 86_400_000;
const YESTERDAY = localDate((NOW - DAY_MS) / 1000);
const mmdd = (d: string) => `${d.slice(4, 6)}/${d.slice(6, 8)}`;
let seq = 0;
const ev = (opcode: string, type: string, from: string, sender: string, msg: string, dMs = 0): eventGameMessage => ({
    EventId: 45, At: Math.floor((NOW + dMs) / 1000), AtMs: NOW + dMs + seq++, Id: `id${seq}`,
    Opcode: opcode, Type: type, From: from, SenderKind: sender, Message: msg,
}) as unknown as eventGameMessage;

const source = ref<sourceState | null>(null);
let w: VueWrapper | null = null;

function mountTab() {
    w = mount(ChatTab, {
        attachTo: document.body,
        global: { provide: {
            [SESSION_KEY as symbol]: () => ({ source }),
            [LICENSE_GUARD_KEY as symbol]: () => false,
        } },
    });
}
const rows = () => Array.from(document.querySelectorAll<HTMLElement>('[data-chat-row]'));
const texts = () => rows().map(r => r.textContent ?? '');
async function click(sel: string) {
    document.querySelector<HTMLElement>(sel)!.click();
    await flushPromises();
}

beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 });
    api.getChatDays.mockResolvedValue([{ date: TODAY, bytes: 10 }, { date: YESTERDAY, bytes: 5 }]);
    api.getChatDay.mockResolvedValue([]);
    api.searchChat.mockResolvedValue([]);
    source.value = { Mode: 'live' } as sourceState;
});
afterEach(() => {
    w?.unmount(); w = null;
    document.body.innerHTML = '';
    liveGameMessages.value = [];
    Object.values(api).forEach(f => f.mockReset());
    settings.saveSetting.mockReset();
});

describe('ChatTab', () => {
    it('a selected group shows its kinds in row 2', async () => {
        mountTab();
        await flushPromises();
        expect(document.querySelector('[data-kind]')).toBeNull();
        await click('[data-group="system"]');
        const kinds = Array.from(document.querySelectorAll('[data-kind]')).map(k => k.getAttribute('data-kind'));
        expect(kinds).toContain('sys.trade');
        expect(kinds).toContain('sys.msg1');
        expect(kinds).not.toContain('chat.normal');
    });

    it('an eye off hides the kind under 全部, saves it, and clicking the kind still shows it', async () => {
        api.getChatDay.mockResolvedValue([
            ev('526C', '<TRADE>/1', '', 'server', '交易一號'),
            ev('526C', '<SYSTEM>/1', '', 'server', '系統一號'),
        ]);
        mountTab();
        await flushPromises();
        expect(texts().join()).toContain('交易一號');
        await click('[data-group="system"]');
        await click('[data-kind="sys.trade"] [data-eye]');
        expect(settings.saveSetting).toHaveBeenLastCalledWith('chatKindVisibility', { 'sys.trade': false });
        await click('[data-group="all"]');
        expect(texts().join()).not.toContain('交易一號');
        expect(texts().join()).toContain('系統一號');
        await click('[data-group="system"]');
        await click('[data-kind="sys.trade"]');
        expect(texts()).toHaveLength(1);
        expect(texts()[0]).toContain('交易一號');
    });

    it('a merged duplicate announcement renders once', async () => {
        const t = '甲 已從 乙 那獲得了 寶物';
        api.getChatDay.mockResolvedValue([
            ev('526C', '<ALL_CHANNELS>/8', '', 'server', t, -300),
            ev('526D', '2', '', 'server', t, -200),
        ]);
        mountTab();
        await flushPromises();
        expect(rows()).toHaveLength(1);
    });

    it('全部-scope search lists hits with a date column and clicking one loads that day', async () => {
        const hit = ev('526C', '*/-', '路人', 'player', '關鍵字在此', -DAY_MS);
        api.searchChat.mockResolvedValue([{ date: YESTERDAY, index: 3, event: hit }]);
        api.getChatDay.mockImplementation(async (d: string) => (d === YESTERDAY ? [hit] : []));
        mountTab();
        await flushPromises();
        await click('[data-scope] button:nth-child(3)');
        const input = document.querySelector<HTMLInputElement>('input[data-search]')!;
        input.value = '關鍵字';
        input.dispatchEvent(new Event('input'));
        await new Promise(r => setTimeout(r, 400));
        await flushPromises();
        expect(api.searchChat).toHaveBeenCalled();
        const hits = document.querySelectorAll<HTMLElement>('[data-hit]');
        expect(hits).toHaveLength(1);
        expect(hits[0].querySelector('[data-hit-date]')!.textContent).toBe(mmdd(YESTERDAY));
        hits[0].click();
        await flushPromises();
        expect(api.getChatDay).toHaveBeenCalledWith(YESTERDAY);
        expect(texts().join()).toContain('關鍵字在此');
    });

    it('replay mode never fetches days and shows the store only', async () => {
        source.value = { Mode: 'replay', File: 'x.pcapng' } as sourceState;
        liveGameMessages.value = [ev('526C', '*/-', '重播者', 'player', '重播內容')];
        mountTab();
        await flushPromises();
        expect(api.getChatDays).not.toHaveBeenCalled();
        expect(api.getChatDay).not.toHaveBeenCalled();
        expect(document.body.textContent).toContain('重播中');
        expect(texts().join()).toContain('重播內容');
    });

    it('shows 即時 without a count and no foot status line', async () => {
        api.getChatDay.mockResolvedValue([ev('526C', '<SYSTEM>/1', '', 'server', '系統一號')]);
        mountTab();
        await flushPromises();
        const text = document.body.textContent ?? '';
        expect(document.querySelector('.live')!.textContent).toBe('● 即時');
        expect(text).not.toMatch(/顯示 \d+ \/ \d+ 則/);
        expect(text).not.toContain('已記錄全部種類');
        expect(document.querySelector('[data-side] [data-contribute]')).not.toBeNull();
    });

    it('a fully hidden group chip stays clickable, faded, and shows its count not 隱藏中', async () => {
        mountTab();
        await flushPromises();
        await click('[data-group="system"]');
        const ids = Array.from(document.querySelectorAll('[data-kind]'))
            .filter(k => k.querySelector('.mdi-eye-outline')).map(k => k.getAttribute('data-kind')!);
        for (const id of ids) await click(`[data-kind="${id}"] [data-eye]`);
        const chip = document.querySelector<HTMLElement>('[data-group="system"]')!;
        expect(chip.classList.contains('hid')).toBe(true);
        expect(chip.textContent).not.toContain('隱藏中');
        expect(chip.querySelector('b')!.textContent).toBe('0');
        await click('[data-group="all"]');
        await click('[data-group="system"]');
        expect(document.querySelector('[data-kind]')).not.toBeNull();
    });

    it('message-row badges carry the full label in the title', async () => {
        api.getChatDay.mockResolvedValue([ev('526C', '<SYSTEM>/1', '', 'server', '系統一號')]);
        mountTab();
        await flushPromises();
        const badge = document.querySelector<HTMLElement>('[data-chat-row] [data-badge]')!;
        expect(badge.classList.contains('compact')).toBe(true);
        expect(badge.getAttribute('title')).toContain(badge.textContent!);
    });

    it('the badge width var follows the longest visible label', async () => {
        api.getChatDay.mockResolvedValue([ev('526C', '<SYSTEM>/1', '', 'server', '系統一號')]);
        mountTab();
        await flushPromises();
        const badge = document.querySelector<HTMLElement>('[data-chat-row] [data-badge]')!;
        const body = document.querySelector<HTMLElement>('[data-body]')!;
        expect(body.style.getPropertyValue('--badge-w')).toBe(`calc(${badge.textContent!.length}em + 12px)`);
    });

    it('an unknown row shows the 未知 badge with Opcode and Type in its title', async () => {
        api.getChatDay.mockResolvedValue([ev('526C', '<NEWTAG>/3', '', 'server', '某種新訊息')]);
        mountTab();
        await flushPromises();
        const badge = document.querySelector<HTMLElement>('[data-badge]')!;
        expect(badge.textContent).toBe('未知');
        expect(badge.getAttribute('title')).toBe('526C <NEWTAG>/3');
    });

    it('live messages of today show up before and after the file loads', async () => {
        liveGameMessages.value = [ev('526C', '*/-', '甲', 'player', '即時訊息')];
        mountTab();
        await flushPromises();
        expect(texts().join()).toContain('即時訊息');
        liveGameMessages.value = [...liveGameMessages.value, ev('526C', '*/-', '乙', 'player', '又一則', 50)];
        await flushPromises();
        expect(rows()).toHaveLength(2);
    });

    it('jumping to a hit on today scrolls to the hit, not the bottom', async () => {
        const scrollTo = vi.fn();
        const ListStub = defineComponent({
            props: ['items', 'itemHeight'],
            setup(props, { slots, expose }) {
                expose({ scrollToIndex: scrollTo });
                return () => h('div', (props.items as unknown[]).map((item, index) => slots.default?.({ item, index })));
            },
        });
        const file = Array.from({ length: 12 }, (_, i) => ev('526C', '*/-', '甲', 'player', i === 8 ? '目標訊息' : `閒聊${i}`, -5000 + i * 10));
        api.getChatDay.mockResolvedValue(file);
        api.searchChat.mockResolvedValue([{ date: TODAY, index: 8, event: file[8] }]);
        w = mount(ChatTab, {
            attachTo: document.body,
            global: {
                stubs: { DVirtualList: ListStub },
                provide: { [SESSION_KEY as symbol]: () => ({ source }), [LICENSE_GUARD_KEY as symbol]: () => false },
            },
        });
        await flushPromises();
        await click('[data-scope] button:nth-child(3)');
        const input = document.querySelector<HTMLInputElement>('input[data-search]')!;
        input.value = '目標';
        input.dispatchEvent(new Event('input'));
        await new Promise(r => setTimeout(r, 400));
        await flushPromises();
        scrollTo.mockClear();
        document.querySelector<HTMLElement>('[data-hit]')!.click();
        await flushPromises();
        expect(scrollTo).toHaveBeenLastCalledWith(3);
        expect(scrollTo).not.toHaveBeenCalledWith(12);
    });

    it('a live message dated tomorrow shows up and refreshes the day list', async () => {
        mountTab();
        await flushPromises();
        expect(api.getChatDays).toHaveBeenCalledTimes(1);
        const tomorrow = localDate((NOW + DAY_MS) / 1000);
        liveGameMessages.value = [ev('526C', '*/-', '甲', 'player', '跨日訊息', DAY_MS)];
        await flushPromises();
        expect(texts().join()).toContain('跨日訊息');
        expect(api.getChatDays).toHaveBeenCalledTimes(2);
        expect(document.querySelector(`[data-day="${tomorrow}"]`)).not.toBeNull();
        expect(document.querySelector(`[data-day="${tomorrow}"]`)!.textContent).toContain('今天');
    });

    it('reloads today when the store is cleared while live, not while replaying', async () => {
        mountTab();
        await flushPromises();
        const n = api.getChatDay.mock.calls.length;
        clearGameMessages();
        await flushPromises();
        expect(api.getChatDay).toHaveBeenCalledTimes(n + 1);
        source.value = { Mode: 'replay' } as sourceState;
        await flushPromises();
        const m = api.getChatDay.mock.calls.length;
        clearGameMessages();
        await flushPromises();
        expect(api.getChatDay).toHaveBeenCalledTimes(m);
    });

    it('the clock passing midnight moves today and refreshes the day list', async () => {
        vi.useFakeTimers({ toFake: ['setInterval', 'Date'], now: NOW });
        try {
            mountTab();
            await flushPromises();
            vi.setSystemTime(NOW + DAY_MS);
            vi.advanceTimersByTime(30_000);
            await flushPromises();
            expect(api.getChatDays).toHaveBeenCalledTimes(2);
            expect(api.getChatDay).toHaveBeenLastCalledWith(localDate((NOW + DAY_MS) / 1000));
        } finally {
            vi.useRealTimers();
        }
    });
});
