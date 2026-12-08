// @vitest-environment happy-dom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { mount, flushPromises, VueWrapper } from '@vue/test-utils';
import UpdateButton from './UpdateButton.vue';
import { resetUpdateStatus } from '@/lib/updateStatus';

vi.mock('@/lib/runtimeEnv', () => ({ isDesktop: () => true }));
vi.mock('@/lib/desktopBridge', () => ({ desktopWindow: async () => null, emitDesktop: vi.fn(async () => {}) }));

const base = { state: 'idle', current: { app: '0.6.1', dataSource: 'tw-v173', dataBuild: 1 }, available: null, progress: { done: 0, total: 0 }, error: '' };
let w: VueWrapper | null = null;
let current: object = base;
const f = vi.fn(async (_u: string, init?: RequestInit) => ({ ok: true, status: 200, json: async () => init?.method === 'POST' && (current as { state: string }).state === 'available' ? { ...current, state: 'applying' } : current }));

async function mountBar(o: object) {
    current = { ...base, ...o };
    vi.stubGlobal('fetch', f);
    w = mount(UpdateButton, { attachTo: document.body });
    await flushPromises();
}
afterEach(() => { w?.unmount(); w = null; resetUpdateStatus(); vi.unstubAllGlobals(); vi.useRealTimers(); f.mockClear(); document.body.innerHTML = ''; });
const q = <T extends HTMLElement>(s: string) => document.querySelector<T>(s);
const avail = { app: { version: '0.7.0', notes: '<b>第一行</b>\n第二行' } };

describe('UpdateButton', () => {
    it('is hidden when idle, disabled or checking', async () => {
        for (const state of ['idle', 'disabled', 'checking']) {
            await mountBar({ state });
            expect(q('[data-update]')).toBeNull();
            w!.unmount(); resetUpdateStatus();
        }
    });
    it('offers the new version and posts apply as JSON', async () => {
        await mountBar({ state: 'available', available: avail });
        expect(q('[data-update-msg]')!.textContent).toContain('mogugi 有新版 v0.7.0');
        expect(q('[data-update-apply]')!.textContent).toContain('更新並重新啟動');
        q('[data-update-apply]')!.click(); await flushPromises();
        const post = f.mock.calls.find(c => c[1]?.method === 'POST')!;
        expect(post[0]).toBe('/api/update/apply');
        expect(post[1]).toMatchObject({ headers: { 'Content-Type': 'application/json' }, body: '{}' });
        expect(q('[data-update-msg]')!.textContent).toContain('正在重新啟動…');
    });
    it('shows notes as plain text on demand', async () => {
        await mountBar({ state: 'available', available: avail });
        expect(q('[data-update-notes]')).toBeNull();
        q('[data-update-notes-toggle]')!.click(); await flushPromises();
        const n = q('[data-update-notes]')!;
        expect(n.textContent).toBe('<b>第一行</b>\n第二行');
        expect(n.querySelector('b')).toBeNull();
    });
    it('shows download percent', async () => {
        await mountBar({ state: 'downloading', progress: { done: 42, total: 100 }, available: avail });
        expect(q('[data-update-msg]')!.textContent).toContain('下載中 42%');
        expect(q('[data-update-apply]')).toBeNull();
    });
    it('shows applying text', async () => {
        await mountBar({ state: 'applying', available: avail });
        expect(q('[data-update-msg]')!.textContent).toContain('正在重新啟動…');
    });
    it('hides an error that did not come from apply', async () => {
        await mountBar({ state: 'error', error: '檢查更新失敗' });
        expect(q('[data-update]')).toBeNull();
    });
    it('shows an apply error as is', async () => {
        await mountBar({ state: 'available', available: avail });
        current = { ...base, state: 'error', error: '更新失敗：無法寫入 mogugi 資料夾', available: avail };
        q('[data-update-apply]')!.click(); await flushPromises();
        expect(q('[data-update-msg]')!.textContent).toContain('更新失敗：無法寫入 mogugi 資料夾');
    });
    it('falls back to a data-only line', async () => {
        await mountBar({ state: 'available', available: { data: { source: 'tw-v174' } } });
        expect(q('[data-update-msg]')!.textContent).toContain('遊戲資料有更新（tw-v174）');
    });
    it('polls every second while downloading and ignores fetch errors', async () => {
        vi.useFakeTimers();
        await mountBar({ state: 'downloading', progress: { done: 1, total: 10 } });
        f.mockClear();
        f.mockRejectedValueOnce(new Error('gone'));
        await vi.advanceTimersByTimeAsync(1000);
        await vi.advanceTimersByTimeAsync(1000);
        expect(f.mock.calls.length).toBe(2);
        expect(q('[data-update-msg]')!.textContent).toContain('下載中');
    });
});

describe('UpdateButton in the title bar', () => {
    it('sits to the left of the import menu', async () => {
        current = { ...base, state: 'downloading', progress: { done: 3, total: 4 }, available: avail };
        vi.stubGlobal('fetch', f);
        const { default: TitleBar } = await import('./TitleBar.vue');
        w = mount(TitleBar, { props: { variant: 'main' }, attachTo: document.body });
        await flushPromises();
        const right = q('.titlebar .right')!;
        expect(right.querySelector('[data-update-msg]')!.textContent).toContain('下載中 75%');
        const imp = right.querySelector('[data-import]')!;
        expect(right.querySelector('[data-update]')!.compareDocumentPosition(imp) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
});
