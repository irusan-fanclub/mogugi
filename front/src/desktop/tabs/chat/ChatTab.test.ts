// @vitest-environment happy-dom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { ref } from 'vue';
import { mount, flushPromises, VueWrapper } from '@vue/test-utils';
import type { eventGameMessage, sourceState } from '@/protocols';

const api = vi.hoisted(() => ({
    getChatDays: vi.fn(), getChatDay: vi.fn(), searchChat: vi.fn(),
}));
vi.mock('@/lib/chatApi', () => api);
const settings = vi.hoisted(() => ({ saveSetting: vi.fn() }));
vi.mock('@/lib/settingsStorage', () => ({
    loadSetting: (_k: string, fallback: unknown) => fallback,
    saveSetting: settings.saveSetting,
}));

import ChatTab from './ChatTab.vue';
import { liveGameMessages, localDate } from '@/lib/chatStore';
import { LICENSE_GUARD_KEY, SESSION_KEY } from '../../session';

const NOW = Date.now();
const TODAY = localDate(NOW / 1000);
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
    api.getChatDays.mockResolvedValue([{ date: TODAY, bytes: 10 }, { date: '20261207', bytes: 5 }]);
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
        const hit = ev('526C', '*/-', '路人', 'player', '關鍵字在此', -86400_000 * 1);
        api.searchChat.mockResolvedValue([{ date: '20261207', index: 3, event: hit }]);
        api.getChatDay.mockImplementation(async (d: string) => (d === '20261207' ? [hit] : []));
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
        expect(hits[0].querySelector('[data-hit-date]')!.textContent).toBe('12/07');
        hits[0].click();
        await flushPromises();
        expect(api.getChatDay).toHaveBeenCalledWith('20261207');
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
});
