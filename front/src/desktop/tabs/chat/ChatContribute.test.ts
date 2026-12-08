// @vitest-environment happy-dom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { mount, flushPromises, VueWrapper } from '@vue/test-utils';

const api = vi.hoisted(() => ({ getDrops: vi.fn(), putDrops: vi.fn() }));
vi.mock('@/lib/dropsApi', () => api);

import ChatContribute from './ChatContribute.vue';

let w: VueWrapper | null = null;
const sw = () => w!.find('[data-contribute-switch]');

afterEach(() => {
    w?.unmount(); w = null;
    api.getDrops.mockReset(); api.putDrops.mockReset();
});

describe('ChatContribute', () => {
    it('starts off, shows nothing else, and never says 公告', async () => {
        api.getDrops.mockResolvedValue({ enabled: false, lastCount: 0, lastAtMs: 0 });
        w = mount(ChatContribute);
        await flushPromises();
        expect(sw().attributes('aria-checked')).toBe('false');
        expect(w.text()).toContain('貢獻資料');
        expect(w.find('[data-contribute-last]').exists()).toBe(false);
        expect(w.html()).not.toContain('公告');
        expect(api.putDrops).not.toHaveBeenCalled();
    });

    it('turning on saves through the API and shows the last upload', async () => {
        api.getDrops.mockResolvedValue({ enabled: false, lastCount: 0, lastAtMs: 0 });
        const at = new Date(2026, 11, 8, 21, 30).getTime();
        api.putDrops.mockResolvedValue({ enabled: true, lastCount: 12, lastAtMs: at });
        w = mount(ChatContribute);
        await flushPromises();
        await sw().trigger('click');
        await flushPromises();
        expect(api.putDrops).toHaveBeenCalledWith(true);
        expect(sw().attributes('aria-checked')).toBe('true');
        expect(w.find('[data-contribute-last]').text()).toBe('已上傳 12 則（12/08 21:30）');
    });

    it('a failed save reverts the switch without an error message', async () => {
        api.getDrops.mockResolvedValue({ enabled: false, lastCount: 0, lastAtMs: 0 });
        api.putDrops.mockRejectedValue(new Error('HTTP 500'));
        w = mount(ChatContribute);
        await flushPromises();
        await sw().trigger('click');
        await flushPromises();
        expect(sw().attributes('aria-checked')).toBe('false');
        expect(w.text()).not.toContain('500');
    });
});
