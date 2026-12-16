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
        // Unnamed rows cannot be stored (normalizeMembers drops them), so skip them.
        if (p.Name === '' || seen.has(p.Name)) continue;
        seen.add(p.Name);
        rows.push({ name: p.Name, isSelf: false });
    }
    return rows;
}

const KEYS: readonly string[] = ['all', 'ccParty', 'cooldown'];

/** The payload an overlay window sends to change one flag. */
export function isSetMember(v: unknown): v is { name: string; key: MemberKey; value: boolean } {
    if (typeof v !== 'object' || v === null) return false;
    const o = v as Record<string, unknown>;
    return typeof o.name === 'string' && o.name !== '' && typeof o.key === 'string' && KEYS.includes(o.key) && typeof o.value === 'boolean';
}

/** The stored entry, or the all-on default for a character not in the list. */
export const storedMember = (list: MemberFilter[], name: string): MemberFilter =>
    list.find(m => m.name === name) ?? { name, all: true, ccParty: true, cooldown: true };

/** A cell is locked when it cannot matter: self's 隊伍CC, or any section while 整體 is off. */
export const memberCellDisabled = (list: MemberFilter[], name: string, key: MemberKey, isSelf: boolean): boolean =>
    (isSelf && key === 'ccParty') || (key !== 'all' && !storedMember(list, name).all);
