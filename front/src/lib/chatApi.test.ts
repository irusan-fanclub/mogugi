import { describe, it, expect, vi, afterEach } from 'vitest';
import type { eventGameMessage } from '@/protocols';
import { LicenseRequiredError } from './configApi';
import { getChatDays, getChatDay, searchChat } from './chatApi';

const ev = (m: string) => ({ EventId: 45, Message: m }) as unknown as eventGameMessage;
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response;

afterEach(() => vi.unstubAllGlobals());

describe('chatApi', () => {
    it('fetches days and a day', async () => {
        const f = vi.fn()
            .mockResolvedValueOnce(ok([{ date: '20261208', bytes: 5 }]))
            .mockResolvedValueOnce(ok([ev('a')]));
        vi.stubGlobal('fetch', f);
        expect(await getChatDays()).toEqual([{ date: '20261208', bytes: 5 }]);
        expect(await getChatDay('20261208')).toHaveLength(1);
        expect(f.mock.calls[1][0]).toBe('/api/chat?date=20261208');
    });

    it('403 throws LicenseRequiredError', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 403, json: async () => ({}) }));
        await expect(getChatDays()).rejects.toBeInstanceOf(LicenseRequiredError);
    });

    it('other errors carry the error text', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 400, json: async () => ({ error: 'bad date' }) }));
        await expect(getChatDay('x')).rejects.toThrow('bad date');
    });

    it('searchChat pages past an all-hidden page and stops at max', async () => {
        const hidden = Array.from({ length: 500 }, (_, i) => ({ date: '20261208', index: i, event: ev('hide') }));
        const shown = Array.from({ length: 5 }, (_, i) => ({ date: '20261207', index: i, event: ev('show') }));
        const f = vi.fn()
            .mockResolvedValueOnce(ok({ items: hidden, next: 'c2' }))
            .mockResolvedValueOnce(ok({ items: shown, next: 'c3' }));
        vi.stubGlobal('fetch', f);
        const hits = await searchChat({ q: 'k', name: '' }, e => e.Message === 'show', 3);
        expect(hits).toHaveLength(3);
        expect(f).toHaveBeenCalledTimes(2);
        expect(f.mock.calls[1][0]).toContain('cursor=c2');
    });

    it('searchChat stops paging once isCurrent turns false', async () => {
        const page = { items: [{ date: 'd', index: 0, event: ev('show') }], next: 'c' };
        const f = vi.fn().mockResolvedValue(ok(page));
        vi.stubGlobal('fetch', f);
        let n = 0;
        await searchChat({ q: 'k', name: '' }, () => true, 500, () => n++ < 3);
        expect(f.mock.calls.length).toBeLessThan(3);
    });

    it('searchChat stops when the cursor is empty', async () => {
        const f = vi.fn().mockResolvedValueOnce(ok({ items: [{ date: 'd', index: 0, event: ev('show') }], next: '' }));
        vi.stubGlobal('fetch', f);
        expect(await searchChat({ q: 'k', name: 'n', from: '20261201' }, () => true)).toHaveLength(1);
        expect(f).toHaveBeenCalledTimes(1);
        expect(f.mock.calls[0][0]).toContain('from=20261201');
    });
});
