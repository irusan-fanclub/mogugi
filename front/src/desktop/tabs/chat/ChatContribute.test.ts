// @vitest-environment happy-dom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { mount, flushPromises, VueWrapper } from '@vue/test-utils';

const api = vi.hoisted(() => ({ getDrops: vi.fn(), putDrops: vi.fn() }));
vi.mock('@/lib/dropsApi', () => api);
const ext = vi.hoisted(() => ({ openExternal: vi.fn() }));
vi.mock('@/lib/openExternal', () => ext);

import ChatContribute from './ChatContribute.vue';

let w: VueWrapper | null = null;
const sw = () => w!.find('[data-contribute-switch]');
const off = { enabled: false, lastCount: 0, lastAtMs: 0 };

afterEach(() => {
    w?.unmount(); w = null;
    api.getDrops.mockReset(); api.putDrops.mockReset(); ext.openExternal.mockReset();
});

describe('ChatContribute', () => {
    it('starts off and never says 公告', async () => {
        api.getDrops.mockResolvedValue(off);
        w = mount(ChatContribute);
        await flushPromises();
        expect(sw().attributes('aria-checked')).toBe('false');
        expect(w.text()).toContain('貢獻資料');
        expect(w.html()).not.toContain('公告');
        expect(api.putDrops).not.toHaveBeenCalled();
    });

    it('turning on saves through the API and shows no upload message', async () => {
        api.getDrops.mockResolvedValue(off);
        api.putDrops.mockResolvedValue({ enabled: true, lastCount: 12, lastAtMs: 1 });
        w = mount(ChatContribute);
        await flushPromises();
        await sw().trigger('click');
        await flushPromises();
        expect(api.putDrops).toHaveBeenCalledWith(true);
        expect(sw().attributes('aria-checked')).toBe('true');
        expect(w.text()).not.toContain('已上傳');
    });

    it('a failed save reverts the switch', async () => {
        api.getDrops.mockResolvedValue(off);
        api.putDrops.mockRejectedValue(new Error('HTTP 500'));
        w = mount(ChatContribute);
        await flushPromises();
        await sw().trigger('click');
        await flushPromises();
        expect(sw().attributes('aria-checked')).toBe('false');
    });

    it('the link button opens the drops page', async () => {
        api.getDrops.mockResolvedValue(off);
        w = mount(ChatContribute);
        await flushPromises();
        await w.find('[data-contribute-link]').trigger('click');
        expect(ext.openExternal).toHaveBeenCalledWith('https://mabinogi.elden-mogu.com/drops/');
    });
});
