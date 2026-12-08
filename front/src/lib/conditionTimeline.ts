import type { EntityConditionState } from '@/eventActor';

/** Maps a raw condition AttackerId to its owner-resolved id and display name. */
export type ResolveAttacker = (attackerId: string) => { id: string; name: string };

/**
 * Stats window: the start/end bounds intersected with the global zoom range
 * (each edge only when both of its bounds exist), else the history's own span.
 */
export function statsWindow(
    history: EntityConditionState[],
    startTime: number | null,
    endTime: number | null,
    rangeMin: number | null,
    rangeMax: number | null,
): { start: number; end: number } | null {
    let start = startTime;
    let end = endTime;
    if (rangeMin !== null && rangeMax !== null) {
        start = start !== null ? Math.max(start, rangeMin) : rangeMin;
        end = end !== null ? Math.min(end, rangeMax) : rangeMax;
    }
    if (start !== null && end !== null) return { start, end };
    if (history.length === 0) return null;
    return { start: history[0].At, end: history[history.length - 1].At };
}
