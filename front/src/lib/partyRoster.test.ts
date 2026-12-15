import { describe, it, expect } from 'vitest';
import { addPartySnapshot, currentParty, partyDuring, type PartySnapshot } from './partyRoster';

const snap = (At: number, ...ids: string[]): PartySnapshot => ({ At, Members: ids.map(Id => ({ Id, Name: Id })) });

describe('partyRoster', () => {
    it('keeps snapshots in At order and skips a repeat of the one in force', () => {
        const h: PartySnapshot[] = [];
        addPartySnapshot(h, snap(200, 'a', 'b'));
        addPartySnapshot(h, snap(100, 'a'));
        expect(addPartySnapshot(h, snap(250, 'a', 'b'))).toBe(false);
        expect(h.map(s => s.At)).toEqual([100, 200]);
    });

    it('no snapshot at all means no roster information', () => {
        expect(currentParty([])).toBeNull();
        expect(partyDuring([], 0, 10)).toBeNull();
    });

    it('the latest snapshot is the current party; an empty one is no party', () => {
        expect([...currentParty([snap(1, 'a'), snap(2, 'a', 'b')])!]).toEqual(['a', 'b']);
        expect(currentParty([snap(1, 'a'), snap(2)])!.size).toBe(0);
    });

    it('a window holds the roster in force at its start and every change inside it', () => {
        const h = [snap(0, 'a'), snap(50, 'a', 'b'), snap(150, 'a', 'b', 'c'), snap(300, 'a')];
        expect([...partyDuring(h, 100, 200)!].sort()).toEqual(['a', 'b', 'c']);
        expect([...partyDuring(h, 10, 40)!]).toEqual(['a']);
        expect([...partyDuring(h, 400, 500)!]).toEqual(['a']);
    });
});
