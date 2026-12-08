import { describe, it, expect } from 'vitest';
import { attributedSkillUses } from './attribution';
import { buildSkillRows } from './skillRows';

const SUMMON = 990001, PET = 30001, PC = 10002;
const actor = (id: string, raceId: number, ownerId: string, ats: number[], SkillId = 7) =>
    ({ id, raceId, ownerId, skillUses: ats.map(At => ({ SkillId, At })) });
const hit = (At: number) => ({ SkillId: 7, At, Damage: 10, IsCritical: false, IsDelayed: false, PetId: '' } as never);

describe('attributedSkillUses', () => {
    const actors = [
        actor('o', PC, '', [1, 5]),
        actor('s', SUMMON, 'o', [3]),
        actor('p', PET, 'o', [2, 4]),
        actor('x', SUMMON, '', [6]),
    ];
    it('merges an owned summon into its owner by time, not a pet', () => {
        expect(attributedSkillUses('o', actors).map(u => u.At)).toEqual([1, 3, 5]);
    });
    it('leaves the pet and an orphan summon as they are', () => {
        expect(attributedSkillUses('p', actors).map(u => u.At)).toEqual([2, 4]);
        expect(attributedSkillUses('x', actors).map(u => u.At)).toEqual([6]);
    });
    it('returns the own list untouched without summons', () => {
        const own = actors[0].skillUses;
        expect(attributedSkillUses('o', [actors[0]])).toBe(own);
    });
    it('gives the owner row the combined cast count and an active hit rate', () => {
        const rows = buildSkillRows({
            damages: [hit(1), hit(3), hit(5)], skillUses: attributedSkillUses('o', actors),
            showPet: true, minAt: null, maxAt: null, skillName: id => `s${id}`, playerSpanSec: 10,
        });
        expect(rows[0].cells.castCount).toBe('3');
        expect(rows[0].cells.activeCastCount).toBe('3');
        expect(rows[0].cells.activeHitRate).not.toBe('-');
    });
});
