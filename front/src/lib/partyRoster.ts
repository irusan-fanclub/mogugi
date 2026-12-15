/** One roster as the backend reported it at At (EventParty); no members means no party. */
export interface PartySnapshot {
    At: number;
    Members: { Id: string; Name: string }[];
}

const sameMembers = (a: PartySnapshot, b: PartySnapshot) =>
    a.Members.length === b.Members.length && a.Members.every((m, i) => m.Id === b.Members[i].Id && m.Name === b.Members[i].Name);

/** Inserts s in At order; a snapshot equal to the one in force before it adds nothing. */
export function addPartySnapshot(h: PartySnapshot[], s: PartySnapshot): boolean {
    let i = h.findIndex(x => x.At > s.At);
    if (i < 0) i = h.length;
    if (i > 0 && sameMembers(h[i - 1], s)) return false;
    if (h[i] && sameMembers(h[i], s)) { h[i] = s; return true; }
    h.splice(i, 0, s);
    return true;
}

/** The roster's member ids now; null when no roster was ever reported (an old log). */
export function currentParty(h: readonly PartySnapshot[]): Set<string> | null {
    if (h.length === 0) return null;
    return new Set(h[h.length - 1].Members.map(m => m.Id));
}

/** Everyone on the roster at some point in [start, end]; null when no roster was ever reported. */
export function partyDuring(h: readonly PartySnapshot[], start: number, end: number): Set<string> | null {
    if (h.length === 0) return null;
    const out = new Set<string>();
    let before: PartySnapshot | undefined;
    for (const s of h) {
        if (s.At <= start) before = s;
        else if (s.At <= end) for (const m of s.Members) out.add(m.Id);
    }
    for (const m of before?.Members ?? []) out.add(m.Id);
    return out;
}
