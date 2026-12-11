// rewardsStore.ts — chest rewards seen this session (party chests + personal chests).
// Kept for the whole session and picked per fight by time, so a later zone change or
// replayed run does not wipe the rewards of a fight still on screen.
import { ref } from 'vue';
import type { eventChestOpened, eventPartyChest } from '@/protocols';

export interface LiveRewards {
    /** Every party chest snapshot; the server sends the full state on every change. */
    parties: eventPartyChest[];
    chests: eventChestOpened[];
    /** When the current dungeon run was entered (unix seconds); null outside one or unknown. */
    runStart: number | null;
    /** Every time a dungeon was left (unix seconds): a fight's rewards end there. */
    exits: number[];
}

export interface FightRewards { party: eventPartyChest | null; chests: eventChestOpened[] }

export const liveRewards = ref<LiveRewards>({ parties: [], chests: [], runStart: null, exits: [] });

export function onPartyChest(e: eventPartyChest): void { liveRewards.value.parties.push(e); }

export function onChestOpened(e: eventChestOpened): void { liveRewards.value.chests.push(e); }

/** Zone change: entering a dungeon from outside starts a run. */
export function onZone(inDungeon: boolean, at: number, wasInDungeon: boolean): void {
    if (!inDungeon) {
        liveRewards.value.runStart = null;
        if (wasInDungeon) liveRewards.value.exits.push(at);
    } else if (!wasInDungeon) liveRewards.value.runStart = at;
}

export function resetRewards(): void { liveRewards.value = { parties: [], chests: [], runStart: null, exits: [] }; }

/**
 * The rewards of the boss that went down at `from`: events at or after it and
 * before the next boss down (`to`, null when none) or leaving the dungeon, whichever
 * is first. Latest party snapshot wins; one chest per owner, the later one replacing the earlier.
 */
export function rewardsIn(r: LiveRewards, from: number, to: number | null): FightRewards {
    for (const x of r.exits) if (x > from && (to === null || x < to)) to = x;
    const inside = (at: number) => at >= from && (to === null || at < to);
    let party: eventPartyChest | null = null;
    for (const p of r.parties) if (inside(p.At)) party = p;
    const byOwner = new Map<string, eventChestOpened>();
    for (const c of r.chests) if (inside(c.At)) byOwner.set(c.Id, c);
    return { party, chests: [...byOwner.values()] };
}
