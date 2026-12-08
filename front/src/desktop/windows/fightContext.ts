import { shallowRef, type ShallowRef } from 'vue';
import type { Span } from '@/lib/activeDps';
import type { EntityConditionState } from '@/eventActor';

/** One target's active-time inputs, independent of the battle tab's selection. */
export interface TargetFight {
    span: { start: number; end: number } | null;
    invincible: Span[];
    excluded: (actorId: string) => Span[];
    activeSec: (actorId: string) => number | null;
}

export const EMPTY_TARGET_FIGHT: TargetFight = { span: null, invincible: [], excluded: () => [], activeSec: () => null };

/** The battle tab's fight, published so chart windows compute the same numbers. */
export interface FightContext {
    span: { start: number; end: number } | null;
    /** Selected target's invincible spans, [] when none. */
    invincible: Span[];
    /** Invincible plus that actor's deaths, as the player row sees them; [] for unknown ids. */
    excluded: (actorId: string) => Span[];
    /** Same value as the player row's activeSec; null for unknown ids. */
    activeSec: (actorId: string) => number | null;
    /** Same numbers for a given target ('' = all); null-ish when it has no data. */
    forTarget: (targetId: string) => TargetFight;
    arcana: (actorId: string) => number | null;
    /** 自身 history; the owner gets the synthetic 戰吼. */
    statusHistory: (actorId: string) => EntityConditionState[];
    /** The list DpsTimeline uses for lane colorIndex. */
    laneColorOrder: number[];
}

export const EMPTY_FIGHT: FightContext = {
    span: null,
    invincible: [],
    excluded: () => [],
    activeSec: () => null,
    forTarget: () => EMPTY_TARGET_FIGHT,
    arcana: () => null,
    statusHistory: () => [],
    laneColorOrder: [],
};

export const fightContext: ShallowRef<FightContext> = shallowRef(EMPTY_FIGHT);
