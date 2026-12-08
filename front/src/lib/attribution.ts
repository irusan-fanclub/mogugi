import { ActorManager } from '@/eventActor';

/** The id a unit's output counts for: its owner for a summon (人偶) whose owner is known, else itself. */
export function attributionId(a: { id: string; raceId: number; ownerId: string }): string {
    return ActorManager.isSummonRace(a.raceId) && a.ownerId ? a.ownerId : a.id;
}

/** A summon whose owner is not known yet: its output cannot be attributed, so it is left unread. */
export const isOrphanSummon = (a: { raceId: number; ownerId: string }): boolean =>
    ActorManager.isSummonRace(a.raceId) && !a.ownerId;

type UseActor<U> = { id: string; raceId: number; ownerId: string; skillUses: U[] };

/** Skill uses that count for `id`: its own plus those of its owned summons, by time. Pets stay out. */
export function attributedSkillUses<U extends { At: number }>(id: string, actors: Iterable<UseActor<U>>): U[] {
    let own: U[] = [];
    const extra: U[][] = [];
    for (const a of actors) {
        if (a.id === id) own = a.skillUses;
        else if (a.skillUses.length && attributionId(a) === id) extra.push(a.skillUses);
    }
    if (!extra.length) return own;
    return [own, ...extra].flat().sort((x, y) => x.At - y.At);
}
