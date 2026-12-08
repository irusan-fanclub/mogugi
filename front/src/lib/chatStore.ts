// chatStore.ts — live game messages of the current source, merged with a day file on demand.
import { ref, shallowRef } from 'vue';
import type { eventGameMessage } from '@/protocols';

/** Since page load, or since the current replay started. */
export const liveGameMessages = shallowRef<eventGameMessage[]>([]);
/** Bumps on every clear, so views can reload what the store dropped. */
export const chatEpoch = ref(0);

export function pushGameMessage(e: eventGameMessage): void { liveGameMessages.value = [...liveGameMessages.value, e]; }
export function clearGameMessages(): void { liveGameMessages.value = []; chatEpoch.value++; }
/** Drops live messages older than local day `date` (day rollover). */
export function pruneGameMessagesBefore(date: string): void {
    const kept = liveGameMessages.value.filter(e => localDate(e.At) >= date);
    if (kept.length !== liveGameMessages.value.length) liveGameMessages.value = kept;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Local-time 'YYYYMMDD' of a unix-seconds timestamp. */
export function localDate(atSec: number): string {
    const d = new Date(atSec * 1000);
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
}

const keyOf = (e: eventGameMessage) => `${e.AtMs}|${e.Id}|${e.Message}`;

/** File events plus the not-yet-flushed live events of `date`, sorted by AtMs (stable). */
export function mergeDay(file: eventGameMessage[], live: eventGameMessage[], date: string): eventGameMessage[] {
    const seen = new Set(file.map(keyOf));
    const out = file.slice();
    for (const e of live) {
        if (localDate(e.At) !== date) continue;
        const k = keyOf(e);
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(e);
    }
    return out.sort((a, b) => a.AtMs - b.AtMs);
}
