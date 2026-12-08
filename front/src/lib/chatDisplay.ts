import type { eventGameMessage } from '../protocols';
import { classify, kindById, isKindVisible, type ChatKind, type KindVisibility } from './chatKinds';

export interface ChatRow { e: eventGameMessage; kind: ChatKind; alsoKinds: string[]; index: number }

const MERGE_WINDOW_MS = 1000;
const isAnn1 = (e: eventGameMessage) => e.Opcode === '526C' && e.Type === '<ALL_CHANNELS>/8';
const isAnn2 = (e: eventGameMessage) => e.Opcode === '526D' && e.Type === '2';

/** Classifies events and folds a 526C/526D announcement pair (same text, within 1 s) into one row. */
export function buildRows(events: eventGameMessage[]): ChatRow[] {
    const rows: ChatRow[] = [];
    const used = new Set<number>();
    for (let i = 0; i < events.length; i++) {
        if (used.has(i)) continue;
        const e = events[i];
        const row: ChatRow = { e, kind: classify(e), alsoKinds: [], index: i };
        const wantAnn1 = isAnn2(e);
        if (wantAnn1 || isAnn1(e)) {
            for (let j = i + 1; j < events.length && events[j].AtMs - e.AtMs <= MERGE_WINDOW_MS; j++) {
                const o = events[j];
                if (used.has(j) || o.Message !== e.Message || !(wantAnn1 ? isAnn1(o) : isAnn2(o))) continue;
                used.add(j);
                row.e = wantAnn1 ? o : e;
                row.kind = kindById('ann.server1')!;
                row.alsoKinds = ['ann.server2'];
                break;
            }
        }
        rows.push(row);
    }
    return rows;
}

export function rowVisible(row: ChatRow, v: KindVisibility): boolean {
    return isKindVisible(row.kind.id, v) || row.alsoKinds.some(id => isKindVisible(id, v));
}

export function displayText(row: ChatRow): string {
    let t = row.e.Message.replace(/<npcvoice\b[^>]*\/>/g, '');
    if ((row.kind.id === 'bc.player1' || row.kind.id === 'bc.player2') && row.e.From) {
        const prefix = `${row.e.From} : `;
        if (t.startsWith(prefix)) t = t.slice(prefix.length);
    }
    return t;
}

export function displayName(row: ChatRow): string {
    const { e } = row;
    if (e.Opcode === '8EA8' && !e.From) return `隊員（${e.Id.slice(-4)}）`;
    if (e.Opcode === '5276' && e.SenderKind === 'self') return '你';
    return e.From;
}

/** Badge text: variants that share a name (全服公告1/2) show as one label. */
export function badgeLabel(kind: ChatKind): string {
    return kind.label.replace(/\d+$/, '');
}

/** Badge column width: as wide as the longest label among the given kinds. */
export function badgeWidth(kinds: Iterable<ChatKind>): string {
    let n = 2;
    for (const k of kinds) n = Math.max(n, badgeLabel(k).length);
    return `calc(${n}em + 12px)`;
}

const TONE: Record<string, string> = {
    'chat.normal': 'say', 'chat.whisper': 'wh', 'chat.party': 'party', 'chat.npc': 'npc', 'sys.trade': 'trade',
};
const GROUP_TONE: Record<string, string> = {
    chat: 'say', broadcast: 'meg', announce: 'ann', system: 'sys', combat: 'bat', other: 'sys',
};

/** Colour family shared by the badge and the sender name. */
export function kindTone(kind: ChatKind): string {
    return TONE[kind.id] ?? GROUP_TONE[kind.group];
}
