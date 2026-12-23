import { describe, it, expect } from 'vitest';
import { castAtsBySkill, skillCastAts } from './skillPayload';

const uses = [1, 5, 10, 20].map(At => ({ SkillId: 1, At })).concat([{ SkillId: 2, At: 6 }]);
const span = { start: 4, end: 12 };

describe('skillCastAts', () => {
    it('excludes casts before or after the fight span', () => {
        expect(skillCastAts(uses, 1, span, null, null, [])).toEqual([5, 10]);
    });
    it('a manual range still narrows the count', () => {
        expect(skillCastAts(uses, 1, span, 6, 12, [])).toEqual([10]);
    });
    it('counts casts per skill with hits only, each falling back to its own hits', () => {
        const h = (At: number, SkillId: number) => ({ At, SkillId, Damage: 1, IsDelayed: false, IsCritical: false });
        const uses = [{ SkillId: 1, At: 5 }, { SkillId: 3, At: 6 }];
        const m = castAtsBySkill(uses, span, null, null, [h(6, 1), h(7, 1), h(8, 2)] as never);
        expect([...m]).toEqual([[1, [5]], [2, [8]]]);
    });

    it('falls back to hits when no casts are recorded', () => {
        const hits = [{ At: 7, Damage: 1, IsDelayed: false, IsCritical: false }] as never;
        expect(skillCastAts([], 1, span, null, null, hits)).toEqual([7]);
    });
});
