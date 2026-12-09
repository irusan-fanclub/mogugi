import { describe, expect, it } from 'vitest';
import type { EntityConditionState } from '@/eventActor';
import { gapsOf, segmentsOf, statusStats } from './statusTimeline';

const resolve = (id: string) => ({ id, name: id ? `n:${id}` : '' });
const snap = (At: number, on: boolean, attacker = ''): EntityConditionState => ({
    At,
    List: on ? [{ CCId: 7, AttackerId: attacker } as any] : [],
});

describe('segmentsOf', () => {
    it('merges refresh gaps', () => {
        const h = [snap(0, true), snap(10, false), snap(10.03, true), snap(20, false)];
        expect(segmentsOf(h, 7, resolve, 99)).toEqual([{ a: 0, b: 20, by: '' }]);
    });
    it('keeps open segment to endSec', () => {
        expect(segmentsOf([snap(5, true)], 7, resolve, 42)).toEqual([{ a: 5, b: 42, by: '' }]);
    });
    it('records applier from first snapshot', () => {
        const h = [snap(0, true, 'A'), snap(3, true, 'B'), snap(6, false)];
        expect(segmentsOf(h, 7, resolve, 9)).toEqual([{ a: 0, b: 6, by: 'n:A' }]);
    });
});

describe('segmentsOf aliases', () => {
    it('counts an alias as the id it merges into', () => {
        const alias = (At: number, CCId: number | null): EntityConditionState => ({ At, List: CCId ? [{ CCId, AttackerId: '' } as any] : [] });
        const h = [alias(0, 912), alias(5, 913), alias(10, null)];
        expect(segmentsOf(h, 912, resolve, 99)).toEqual([{ a: 0, b: 10, by: '' }]);
        expect(segmentsOf(h, 913, resolve, 99)).toEqual([{ a: 0, b: 10, by: '' }]);
    });
});

describe('gapsOf', () => {
    it('subtracts invincible', () => {
        const segs = [{ a: 0, b: 10, by: '' }, { a: 30, b: 40, by: '' }];
        expect(gapsOf(segs, [0, 100], [[15, 25]])).toEqual([[10, 15], [25, 30]]);
    });
});

describe('statusStats', () => {
    it('computes coverage and gaps', () => {
        const segs = [{ a: 0, b: 50, by: '' }, { a: 60, b: 100, by: '' }];
        const s = statusStats(segs, [0, 100], [[0, 5]], []);
        expect(s.n).toBe(2);
        expect(s.covAll).toBeCloseTo(0.9);
        expect(s.covActive).toBeCloseTo(85 / 95);
        expect(s.maxGap).toBeCloseTo(10);
        expect(s.first).toBe(0);
    });
    it('with no segments', () => {
        expect(statusStats([], [0, 100], [], [])).toEqual({ n: 0, covAll: 0, covActive: 0, maxGap: null, first: null });
    });
});
