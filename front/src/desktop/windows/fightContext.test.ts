import { describe, it, expect } from 'vitest';
import { EMPTY_FIGHT } from './fightContext';
import { laneColorVar } from '../charts/dpsTimelineOption';

describe('fightContext', () => {
    it('EMPTY_FIGHT answers empty for any id', () => {
        expect(EMPTY_FIGHT.excluded('x')).toEqual([]);
        expect(EMPTY_FIGHT.activeSec('x')).toBeNull();
        expect(EMPTY_FIGHT.arcana('x')).toBeNull();
    });
    it('laneColorVar maps a colour index to its lane token', () => {
        expect(laneColorVar(1)).toBe('--c-lane-8');
    });
});
