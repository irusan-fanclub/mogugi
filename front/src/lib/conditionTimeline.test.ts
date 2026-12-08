import { describe, it, expect } from 'vitest';
import type { EntityConditionState } from '@/eventActor';
import { statsWindow } from './conditionTimeline';

const st = (At: number): EntityConditionState => ({ At, List: [] });

describe('statsWindow', () => {
    const h = [st(10), st(50)];
    it('falls back to the history span', () => expect(statsWindow(h, null, null, null, null)).toEqual({ start: 10, end: 50 }));
    it('intersects bounds with the zoom range', () => {
        expect(statsWindow(h, 20, 40, 30, 60)).toEqual({ start: 30, end: 40 });
        expect(statsWindow(h, null, null, 30, 60)).toEqual({ start: 30, end: 60 });
    });
    it('is null for an empty history without bounds', () => expect(statsWindow([], null, null, null, null)).toBeNull());
});
