import { describe, expect, it } from 'vitest';
import { isSetMember, isShown, memberRows, moveMember, normalizeMembers, removeMember, setMember, type MemberFilter } from './memberFilter';

const mk = (name: string): MemberFilter => ({ name, all: true, ccParty: true, cooldown: true });

describe('memberFilter', () => {
    it('setMember appends, updates and never removes', () => {
        const l = setMember([], 'A', 'ccParty', false);
        expect(l).toEqual([{ name: 'A', all: true, ccParty: false, cooldown: true }]);
        const back = setMember(l, 'A', 'ccParty', true);
        expect(back).toEqual([mk('A')]);
        expect(l[0].ccParty).toBe(false);
    });

    it('isShown follows the flags', () => {
        const l = setMember([], 'A', 'ccParty', false);
        expect(isShown(l, 'A', 'ccParty')).toBe(false);
        expect(isShown(l, 'A', 'cooldown')).toBe(true);
        const off = setMember([], 'A', 'all', false);
        for (const k of ['all', 'ccParty', 'cooldown'] as const) expect(isShown(off, 'A', k)).toBe(false);
        expect(isShown(l, 'B', 'all')).toBe(true);
        expect(isShown(l, undefined, 'all')).toBe(true);
    });

    it('normalizeMembers cleans input', () => {
        expect(normalizeMembers([{ name: 'A' }, { name: 'A', all: false }, { name: '' }, 3])).toEqual([mk('A')]);
        expect(normalizeMembers(null)).toEqual([]);
        expect(normalizeMembers([{ name: 'A', all: 'no' }])).toEqual([mk('A')]);
    });

    it('moveMember and removeMember', () => {
        const [a, b, c] = ['a', 'b', 'c'].map(mk);
        expect(moveMember([a, b, c], 0, 2)).toEqual([b, c, a]);
        expect(removeMember([a, b], 'a')).toEqual([b]);
    });

    it('isSetMember accepts only a name, a known key and a boolean', () => {
        expect(isSetMember({ name: 'A', key: 'all', value: false })).toBe(true);
        expect(isSetMember({ name: 'A', key: 'x', value: false })).toBe(false);
        expect(isSetMember({ name: '', key: 'all', value: true })).toBe(false);
        expect(isSetMember({ name: 'A', key: 'all', value: 'no' })).toBe(false);
        expect(isSetMember(null)).toBe(false);
    });

    it('memberRows skips unnamed roster entries', () => {
        expect(memberRows([{ Id: '1', Name: '' }, { Id: '2', Name: 'B' }], 'Me'))
            .toEqual([{ name: 'Me', isSelf: true }, { name: 'B', isSelf: false }]);
    });
});
