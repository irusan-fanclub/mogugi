// @vitest-environment happy-dom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { mount, flushPromises, VueWrapper } from '@vue/test-utils';
import AboutTab from './AboutTab.vue';
import { resetUpdateStatus } from '@/lib/updateStatus';
import { useToast } from '../../ui/useToast';

const st = (o: object) => ({ state: 'idle', current: { app: '0.6.1', dataSource: 'tw-v173', dataBuild: 1 }, available: null, progress: { done: 0, total: 0 }, error: '', ...o });
function stubApi(get: object, check?: () => object | Error) {
    const f = vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
            const r = check!();
            if (r instanceof Error) throw r;
            return { ok: true, status: 200, json: async () => r };
        }
        return { ok: true, status: 200, json: async () => get };
    });
    vi.stubGlobal('fetch', f);
    return f;
}

let w: VueWrapper | null = null;
// Mounting polls /api/update; without a stub it goes out to happy-dom's localhost:3000.
beforeEach(() => { stubApi(st({})); });
afterEach(() => { resetUpdateStatus(); useToast().items.splice(0); w?.unmount(); w = null; document.body.innerHTML = ''; vi.unstubAllGlobals(); });
const q = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;

describe('AboutTab', () => {
    it('shows version and credits in both languages', () => {
        w = mount(AboutTab, { attachTo: document.body });
        const t = q('[data-about]').textContent!;
        expect(t).toContain(`v${__APP_VERSION__}`);
        expect(t).toContain('prilus/dilmatulgi');
        expect(t).toContain('Thanks to the original author');
    });
    it('copies the discord link and shows the discord icon', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        w = mount(AboutTab, { attachTo: document.body });
        expect(q('[data-discord] svg.discord-icon')).toBeTruthy();
        q('[data-discord]').click(); await flushPromises();
        expect(writeText).toHaveBeenCalledWith('https://discord.gg/pJQsN4HgsD');
    });
    it('shows app and data versions and the check button', async () => {
        stubApi(st({}));
        w = mount(AboutTab, { attachTo: document.body }); await flushPromises();
        const t = q('[data-versions]').textContent!;
        expect(t).toContain('程式版本 v0.6.1');
        expect(t).toContain('遊戲資料 tw-v173');
        expect(q('[data-check-update]').textContent).toContain('檢查更新');
    });
    it('says the data is missing when dataSource is empty', async () => {
        stubApi(st({ current: { app: '0.6.1', dataSource: '', dataBuild: 0 } }));
        w = mount(AboutTab, { attachTo: document.body }); await flushPromises();
        expect(q('[data-versions]').textContent).toContain('遊戲資料缺少');
    });
    it('toasts the latest-version result with a JSON POST', async () => {
        const f = stubApi(st({}), () => st({}));
        w = mount(AboutTab, { attachTo: document.body }); await flushPromises();
        q('[data-check-update]').click(); await flushPromises();
        expect(useToast().items.map(i => i.text)).toContain('已是最新版本');
        const post = f.mock.calls.find(c => c[1]?.method === 'POST')!;
        expect(post[0]).toBe('/api/update/check');
        expect(post[1]).toMatchObject({ headers: { 'Content-Type': 'application/json' }, body: '{}' });
    });
    it('toasts a failure when the check fails', async () => {
        stubApi(st({}), () => st({ state: 'error', error: '檢查更新失敗' }));
        w = mount(AboutTab, { attachTo: document.body }); await flushPromises();
        q('[data-check-update]').click(); await flushPromises();
        expect(useToast().items.map(i => i.text)).toContain('檢查更新失敗');
    });
    it('shows the dev-build note instead of the button when disabled', async () => {
        stubApi(st({ state: 'disabled' }));
        w = mount(AboutTab, { attachTo: document.body }); await flushPromises();
        expect(q('[data-versions]').textContent).toContain('開發版，不檢查更新');
        expect(document.querySelector('[data-check-update]')).toBeNull();
    });
});
