import { describe, it, expect, vi, afterEach } from 'vitest';
import { db } from '@/store';
import { loadNameMaps } from './gameData';

describe('loadNameMaps', () => {
    afterEach(() => vi.restoreAllMocks());

    it('resolves false when the db opens but a required query throws', async () => {
        vi.spyOn(db.value, 'tryOpen').mockResolvedValue();
        vi.spyOn(db.value, 'getSortedListData').mockRejectedValue(new Error('malformed'));
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        await expect(loadNameMaps()).resolves.toBe(false);
    });
});
