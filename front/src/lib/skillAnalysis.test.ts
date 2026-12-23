import { describe, it, expect } from 'vitest';
import {
    MAX_GROUPS, defaultGroups, isGroupsState, matchesGroup, addGroup, removeGroup, moveGroup,
    skillStats, groupStats, coverage, type SkillGroup, type SkillGroupsState,
} from './skillAnalysis';

const grp = (id: string, conds: SkillGroup['conds'] = []): SkillGroup => ({ id, name: id, conds });
const cc = (CCId: number) => ({ CCId });
const hit = (At: number, Damage: number, o: Record<string, unknown> = {}) =>
    ({ At, Damage, IsCritical: false, IsDelayed: false, Conditions: [], TargetConditions: [], ...o } as never);

describe('matchesGroup', () => {
    it('matches everything with no conds', () => {
        expect(matchesGroup([], [], grp('a'))).toBe(true);
    });
    it('has:true needs the cc present', () => {
        const g = grp('a', [{ side: 'self', ccId: 7, has: true }]);
        expect(matchesGroup([], [], g)).toBe(false);
        expect(matchesGroup([7], [], g)).toBe(true);
    });
    it('has:false matches when the cc is absent', () => {
        const g = grp('a', [{ side: 'self', ccId: 7, has: false }]);
        expect(matchesGroup([], [], g)).toBe(true);
        expect(matchesGroup([7], [], g)).toBe(false);
    });
    it('judges self and target separately', () => {
        const g = grp('a', [{ side: 'target', ccId: 7, has: true }]);
        expect(matchesGroup([7], [], g)).toBe(false);
        expect(matchesGroup([], [7], g)).toBe(true);
    });
    it('treats an alias as the id it merges into', () => {
        const g = grp('a', [{ side: 'self', ccId: 912, has: true }]);
        expect(matchesGroup([913], [], g)).toBe(true);
        expect(matchesGroup([912], [], grp('b', [{ side: 'self', ccId: 913, has: true }]))).toBe(true);
    });
    it('ANDs conditions', () => {
        const g = grp('a', [{ side: 'self', ccId: 1, has: true }, { side: 'target', ccId: 2, has: true }]);
        expect(matchesGroup([1], [], g)).toBe(false);
        expect(matchesGroup([1], [2], g)).toBe(true);
    });
});

describe('group state ops', () => {
    it('defaults to the 戰吼 × 崩壞的波動 split with 正常 as base', () => {
        const s = defaultGroups();
        const w = (has: boolean) => ({ side: 'self', ccId: 900206, has });
        const b = (has: boolean) => ({ side: 'target', ccId: 803, has });
        expect(s.groups.map(g => [g.name, g.conds])).toEqual([
            ['吼崩', [w(true), b(true)]],
            ['純吼', [w(true), b(false)]],
            ['純崩', [w(false), b(true)]],
            ['正常', [w(false), b(false)]],
        ]);
        expect(s.baseId).toBe(s.groups[3].id);
        expect(new Set(s.groups.map(g => g.id)).size).toBe(4);
        expect(isGroupsState(s)).toBe(true);
    });
    it('removing the base makes the last group the base', () => {
        const s = defaultGroups();
        const r = removeGroup(s, s.baseId);
        expect(r.groups).toHaveLength(3);
        expect(r.baseId).toBe(r.groups[2].id);
    });
    it('removing a non-base keeps the base', () => {
        const s = defaultGroups();
        expect(removeGroup(s, s.groups[1].id).baseId).toBe(s.baseId);
    });
    it('does not remove the last group', () => {
        let s = defaultGroups();
        while (s.groups.length > 1) s = removeGroup(s, s.groups[0].id);
        expect(s.groups).toHaveLength(1);
        expect(removeGroup(s, s.groups[0].id)).toBe(s);
    });
    it('cannot add past MAX_GROUPS', () => {
        let s = defaultGroups();
        for (let i = 0; i < 10; i++) s = addGroup(s);
        expect(s.groups).toHaveLength(MAX_GROUPS);
        expect(s.groups.slice(4).map(g => g.name)).toEqual(['組別1', '組別2']);
        expect(new Set(s.groups.map(g => g.id)).size).toBe(MAX_GROUPS);
    });
    it('moveGroup reorders and keeps base', () => {
        const s = defaultGroups();
        const [a, b, c, d] = s.groups.map(g => g.id);
        const m = moveGroup(s, 0, 2);
        expect(m.groups.map(g => g.id)).toEqual([b, c, a, d]);
        expect(m.baseId).toBe(s.baseId);
    });
});

describe('isGroupsState', () => {
    it('accepts defaults', () => expect(isGroupsState(defaultGroups())).toBe(true));
    it('rejects bad shapes', () => {
        expect(isGroupsState({})).toBe(false);
        expect(isGroupsState({ groups: [], baseId: 'a' })).toBe(false);
        expect(isGroupsState({ groups: [grp('a')], baseId: 'zz' })).toBe(false);
    });
});

describe('skillStats', () => {
    it('computes cast rate and gaps', () => {
        const s = skillStats({
            hits: [hit(0, 100), hit(10, 300, { IsCritical: true }), hit(30, 200, { IsDelayed: true })],
            castAts: [0, 10, 30], excluded: [], activeSec: 20,
        });
        expect(s.casts).toBe(3);
        expect(s.castsPerSec).toBe(0.15);
        expect(s.castGapAvg).toBe(15);
        expect(s.castGapMax).toBe(20);
        expect(s.hits).toBe(2);
        expect(s.damage).toBe(600);
        expect(s.normalAvg).toBe(100);
        expect(s.critAvg).toBe(300);
        expect(s.critRate).toBe(0.5);
        expect(s.max).toBe(300);
        expect(s.dps).toBe(30);
        expect(s.activeCasts).toBe(3);
        expect(s.activeHits).toBe(2);
        expect(s.activeHitRate).toBeCloseTo(2 / 3);
    });
    it('counts only active casts per active second', () => {
        const s = skillStats({ hits: [hit(10, 5)], castAts: [0, 10, 20], excluded: [[0, 5]], activeSec: 20 });
        expect(s.casts).toBe(3);
        expect(s.activeCasts).toBe(2);
        expect(s.castsPerSec).toBe(0.1);
    });
    it('uses nulls when there are no casts or samples', () => {
        const s = skillStats({ hits: [], castAts: [], excluded: [], activeSec: 20 });
        expect(s.castsPerSec).toBeNull();
        expect(s.castGapAvg).toBeNull();
        expect(s.castGapMax).toBeNull();
        expect(s.activeHitRate).toBeNull();
        expect(s.normalAvg).toBeNull();
        expect(s.critAvg).toBeNull();
        expect(s.critRate).toBeNull();
        expect(s.max).toBeNull();
    });
    it('nulls per-second numbers when activeSec is 0 or null', () => {
        for (const activeSec of [0, null]) {
            const s = skillStats({ hits: [hit(0, 5)], castAts: [0, 1], excluded: [], activeSec });
            expect(s.castsPerSec).toBeNull();
            expect(s.dps).toBeNull();
        }
    });
    it('a single cast has no gap', () => {
        const s = skillStats({ hits: [], castAts: [4], excluded: [], activeSec: 10 });
        expect(s.castGapAvg).toBeNull();
        expect(s.castGapMax).toBeNull();
    });
    it('dps leaves out damage inside excluded spans', () => {
        const s = skillStats({ hits: [hit(1, 100), hit(8, 900)], castAts: [0], excluded: [[6, 9]], activeSec: 10 });
        expect(s.damage).toBe(1000);
        expect(s.dps).toBe(10);
    });
    it('active counts skip excluded spans', () => {
        const s = skillStats({ hits: [hit(1, 5), hit(8, 5)], castAts: [0, 7], excluded: [[6, 9]], activeSec: 10 });
        expect(s.activeCasts).toBe(1);
        expect(s.activeHits).toBe(1);
        expect(s.activeHitRate).toBe(1);
    });
});

describe('groupStats', () => {
    const two = (): SkillGroupsState => ({
        groups: [grp('a', [{ side: 'self', ccId: 1, has: false }]), grp('b', [{ side: 'self', ccId: 1, has: true }])],
        baseId: 'a',
    });
    it('computes diffs against the base', () => {
        const hits = [hit(0, 100), hit(5, 120, { Conditions: [cc(1)] }), hit(6, 240, { Conditions: [cc(1)], IsCritical: true })];
        const [a, b] = groupStats(hits, [0, 5, 6], two(), 460);
        expect(a.normalDiff).toBeNull();
        expect(b.normalAvg).toBe(120);
        expect(b.normalDiff).toBeCloseTo(0.2);
        expect(b.critDiff).toBeNull();
        expect(b.hits).toBe(2);
        expect(b.max).toBe(240);
        expect(b.share).toBeCloseTo(360 / 460);
    });
    it('null base avg gives null diff', () => {
        const hits = [hit(5, 120, { Conditions: [cc(1)] })];
        const [a, b] = groupStats(hits, [5], two(), 120);
        expect(a.normalAvg).toBeNull();
        expect(b.normalDiff).toBeNull();
    });
    it('overlapping groups can exceed total share', () => {
        const s: SkillGroupsState = { groups: [grp('a'), grp('b')], baseId: 'a' };
        const r = groupStats([hit(0, 50), hit(1, 50)], [0], s, 100);
        expect(r[0].share + r[1].share).toBe(2);
    });
    it('share is 0 when skillTotal is 0', () => {
        const s: SkillGroupsState = { groups: [grp('a')], baseId: 'a' };
        expect(groupStats([hit(0, 0)], [0], s, 0)[0].share).toBe(0);
    });
    it('three hits from one cast count as one cast', () => {
        const s: SkillGroupsState = { groups: [grp('a')], baseId: 'a' };
        const r = groupStats([hit(1, 1), hit(1.1, 1), hit(1.2, 1)], [1, 5], s, 3);
        expect(r[0].casts).toBe(1);
        expect(r[0].hits).toBe(3);
    });
    it('casts by skill: a hit counts its own skill\'s cast, not a later one of another', () => {
        const s: SkillGroupsState = { groups: [grp('a')], baseId: 'a' };
        const hits = [hit(3, 1, { SkillId: 1 }), hit(4, 1, { SkillId: 1 })];
        expect(groupStats(hits, new Map([[1, [1]], [2, [2, 3.5]]]), s, 2)[0].casts).toBe(1);
    });
    it('hits before any cast are not attributed', () => {
        const s: SkillGroupsState = { groups: [grp('a')], baseId: 'a' };
        expect(groupStats([hit(0, 1)], [5], s, 1)[0].casts).toBe(0);
    });
});

describe('coverage', () => {
    it('is the fraction of hits with the cc', () => {
        const hits = [hit(0, 1, { Conditions: [cc(7)] }), hit(1, 1), hit(2, 1), hit(3, 1, { TargetConditions: [cc(7)] })];
        expect(coverage(hits, 'self', 7)).toBe(0.25);
        expect(coverage(hits, 'target', 7)).toBe(0.25);
        expect(coverage([], 'self', 7)).toBe(0);
    });
});
