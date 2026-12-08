// rewardsStore.ts — live chest rewards of the current fight (party chest + personal chests).
import { ref } from 'vue';
import type { eventChestOpened, eventPartyChest } from '@/protocols';

export interface LiveRewards { party: eventPartyChest | null; chests: eventChestOpened[] }

export const liveRewards = ref<LiveRewards>({ party: null, chests: [] });

/** The server sends the full state on every change; keep the latest. */
export function onPartyChest(e: eventPartyChest): void { liveRewards.value.party = e; }

/** One chest per owner; a repeat replaces the earlier one in place. */
export function onChestOpened(e: eventChestOpened): void {
    const list = liveRewards.value.chests;
    const i = list.findIndex(c => c.Id === e.Id);
    if (i >= 0) list[i] = e; else list.push(e);
}

export function resetRewards(): void { liveRewards.value = { party: null, chests: [] }; }
