export type MemberKey = 'all' | 'ccParty' | 'cooldown';

/** Per-character overlay visibility: `all` hides the character everywhere, the others per section. */
export interface MemberFilter { name: string; all: boolean; ccParty: boolean; cooldown: boolean }

const flag = (v: unknown): boolean => typeof v === 'boolean' ? v : true;

export function normalizeMembers(v: unknown): MemberFilter[] {
    if (!Array.isArray(v)) return [];
    const seen = new Set<string>();
    const out: MemberFilter[] = [];
    for (const x of v) {
        const m = typeof x === 'object' && x !== null ? x as Record<string, unknown> : {};
        if (typeof m.name !== 'string' || m.name === '' || seen.has(m.name)) continue;
        seen.add(m.name);
        out.push({ name: m.name, all: flag(m.all), ccParty: flag(m.ccParty), cooldown: flag(m.cooldown) });
    }
    return out;
}

/** Updates the entry in place, or appends it with every other flag on. Never removes. */
export function setMember(list: MemberFilter[], name: string, key: MemberKey, value: boolean): MemberFilter[] {
    if (list.some(f => f.name === name)) return list.map(f => f.name === name ? { ...f, [key]: value } : { ...f });
    return [...list.map(f => ({ ...f })), { name, all: true, ccParty: true, cooldown: true, [key]: value }];
}

export const removeMember = (list: MemberFilter[], name: string): MemberFilter[] =>
    list.filter(f => f.name !== name).map(f => ({ ...f }));

export function moveMember(list: MemberFilter[], from: number, to: number): MemberFilter[] {
    const out = list.map(f => ({ ...f }));
    if (from < 0 || from >= out.length || to < 0 || to >= out.length) return out;
    out.splice(to, 0, ...out.splice(from, 1));
    return out;
}

export function isShown(list: MemberFilter[], name: string | undefined, key: MemberKey): boolean {
    if (name === undefined) return true;
    const f = list.find(x => x.name === name);
    return !f || (f.all && (key === 'all' || f[key]));
}

/** Roster rows for the settings page: self first (even if absent from the roster), then the others. */
export function memberRows(party: { Id: string; Name: string }[], ownerName: string): { name: string; isSelf: boolean }[] {
    const rows = ownerName ? [{ name: ownerName, isSelf: true }] : [];
    const seen = new Set(rows.map(r => r.name));
    for (const p of party) {
        if (seen.has(p.Name)) continue;
        seen.add(p.Name);
        rows.push({ name: p.Name, isSelf: false });
    }
    return rows;
}
