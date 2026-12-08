// chatApi.ts — game message log endpoints (/api/chat/*).
import type { eventGameMessage } from '@/protocols';
import { LicenseRequiredError } from './configApi';

export interface ChatHit { date: string; index: number; event: eventGameMessage }

async function getJson<T>(url: string): Promise<T> {
    const r = await fetch(url);
    if (r.status === 403) throw new LicenseRequiredError();
    if (!r.ok) {
        let msg = `HTTP ${r.status}`;
        try {
            const d = await r.json() as { error?: string };
            if (d.error) msg = d.error;
        } catch { /* non-JSON error body; keep the HTTP status */ }
        throw new Error(msg);
    }
    return await r.json() as T;
}

export async function getChatDays(): Promise<Array<{ date: string; bytes: number }>> {
    return await getJson('/api/chat/days');
}

/** Events in file order: the array index is the line index. */
export async function getChatDay(date: string): Promise<eventGameMessage[]> {
    return await getJson(`/api/chat?date=${encodeURIComponent(date)}`);
}

/** Pages through the server search until `max` visible hits or no cursor is left. */
export async function searchChat(
    p: { q: string; name: string; from?: string; to?: string },
    visible: (e: eventGameMessage) => boolean,
    max = 500,
    isCurrent?: () => boolean,
): Promise<ChatHit[]> {
    const hits: ChatHit[] = [];
    let cursor = '';
    do {
        if (isCurrent && !isCurrent()) return hits;
        const qs = new URLSearchParams({ q: p.q, name: p.name, limit: '500' });
        if (p.from) qs.set('from', p.from);
        if (p.to) qs.set('to', p.to);
        if (cursor) qs.set('cursor', cursor);
        const page = await getJson<{ items: ChatHit[]; next: string }>(`/api/chat/search?${qs}`);
        if (isCurrent && !isCurrent()) return hits;
        for (const h of page.items ?? []) {
            if (!visible(h.event)) continue;
            hits.push(h);
            if (hits.length >= max) return hits;
        }
        cursor = page.next;
    } while (cursor);
    return hits;
}
