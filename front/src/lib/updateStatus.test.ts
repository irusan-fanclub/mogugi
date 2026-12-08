// @vitest-environment happy-dom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { mount, VueWrapper } from '@vue/test-utils';
import { useUpdateStatus, resetUpdateStatus, check, apply } from './updateStatus';
const useStatusFlag = () => { let r!: ReturnType<typeof useUpdateStatus>; mount(defineComponent({ setup() { r = useUpdateStatus(); return () => h('div'); } })).unmount(); return r; };

const base = { state: 'idle', current: { app: '0.6.1', dataSource: 'tw-v173', dataBuild: 1 }, available: null, progress: { done: 0, total: 0 }, error: '', checkedAt: 1 };
const Host = defineComponent({ setup() { useUpdateStatus(); return () => h('div'); } });
let w: VueWrapper | null = null;
afterEach(() => { w?.unmount(); w = null; resetUpdateStatus(); vi.unstubAllGlobals(); vi.useRealTimers(); });
const ok = (j: object) => ({ ok: true, status: 200, json: async () => j });
const gets = (f: ReturnType<typeof vi.fn>) => f.mock.calls.filter(c => !c[1]?.method).length;

describe('updateStatus polling', () => {
    it('polls every 3 s right after start until the first check lands', async () => {
        vi.useFakeTimers();
        let checked = 0;
        const f = vi.fn(async () => ok({ ...base, checkedAt: checked }));
        vi.stubGlobal('fetch', f);
        w = mount(Host); await vi.advanceTimersByTimeAsync(0);
        f.mockClear();
        await vi.advanceTimersByTimeAsync(3000);
        expect(gets(f)).toBe(1);
        checked = 123;
        await vi.advanceTimersByTimeAsync(3000); // this poll sees checkedAt
        f.mockClear();
        await vi.advanceTimersByTimeAsync(59_000);
        expect(gets(f)).toBe(0);
    });
    it('gives up fast polling 30 s after start when no check ever runs', async () => {
        vi.useFakeTimers();
        const f = vi.fn(async () => ok({ ...base, checkedAt: 0 }));
        vi.stubGlobal('fetch', f);
        w = mount(Host); await vi.advanceTimersByTimeAsync(0);
        await vi.advanceTimersByTimeAsync(31_000); // last early poll at 30 s schedules the next at 90 s
        f.mockClear();
        await vi.advanceTimersByTimeAsync(58_000);
        expect(gets(f)).toBe(0);
    });
    it('speeds up to 1 s once apply moves the state to downloading', async () => {
        vi.useFakeTimers();
        const f = vi.fn(async (_u: string, init?: RequestInit) =>
            ok(init?.method === 'POST' ? { ...base, state: 'downloading' } : { ...base, state: 'available' }));
        vi.stubGlobal('fetch', f);
        w = mount(Host); await vi.advanceTimersByTimeAsync(0);
        await apply();
        f.mockClear();
        await vi.advanceTimersByTimeAsync(1000);
        expect(gets(f)).toBe(1);
    });
    it('leaves exactly one timer after stop and start during an in-flight poll', async () => {
        vi.useFakeTimers();
        let release: (() => void) | undefined;
        let hold = false;
        const f = vi.fn(async (_u: string, init?: RequestInit) => {
            if (hold && !init?.method) { hold = false; await new Promise<void>(r => { release = r; }); }
            return ok(base);
        });
        vi.stubGlobal('fetch', f);
        w = mount(Host); await vi.advanceTimersByTimeAsync(0);
        hold = true;
        await vi.advanceTimersByTimeAsync(60_000); // poll now in flight
        w.unmount();
        w = mount(Host); await vi.advanceTimersByTimeAsync(0);
        release!(); await vi.advanceTimersByTimeAsync(0);
        f.mockClear();
        await vi.advanceTimersByTimeAsync(3 * 60_000);
        expect(gets(f)).toBe(3);
    });
    it('check() clears the apply flag so a later check error stays out of the bar', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ok({ ...base, state: 'error', error: 'x' })));
        const { applyStarted } = useStatusFlag();
        await apply();
        expect(applyStarted.value).toBe(true);
        await check();
        expect(applyStarted.value).toBe(false);
    });
});
