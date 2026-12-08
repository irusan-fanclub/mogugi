import { ActorManager } from '@/eventActor';

/** The id a unit's output counts for: its owner for a summon (人偶) whose owner is known, else itself. */
export function attributionId(a: { id: string; raceId: number; ownerId: string }): string {
    return ActorManager.isSummonRace(a.raceId) && a.ownerId ? a.ownerId : a.id;
}

/** A summon whose owner is not known yet: its output cannot be attributed, so it is left unread. */
export const isOrphanSummon = (a: { raceId: number; ownerId: string }): boolean =>
    ActorManager.isSummonRace(a.raceId) && !a.ownerId;
