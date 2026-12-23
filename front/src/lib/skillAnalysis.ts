import type { EntityDamage } from '@/eventActor';
import { isExcluded, type Span } from './activeDps';
import { computeCritStats } from './critStats';
import { canonCC } from './effectTimeline';
import { activeCounts } from './skillRows';

export const MAX_GROUPS = 6;

export type CondSide = 'self' | 'target';
export interface GroupCond { side: CondSide; ccId: number; has: boolean }
export interface SkillGroup { id: string; name: string; conds: GroupCond[] }
export interface SkillGroupsState { groups: SkillGroup[]; baseId: string }

let idSeq = 0;
const newId = () => `g${Date.now().toString(36)}${idSeq++}`;

const WARCRY_CC = 900206;
const COLLAPSE_CC = 803; // 崩壞的波動, on the target

/** 戰吼 × 崩壞的波動, each against 正常 (neither). */
export function defaultGroups(): SkillGroupsState {
    const g = (name: string, warcry: boolean, collapse: boolean): SkillGroup => ({
        id: newId(), name,
        conds: [{ side: 'self', ccId: WARCRY_CC, has: warcry }, { side: 'target', ccId: COLLAPSE_CC, has: collapse }],
    });
    const groups = [g('吼崩', true, true), g('純吼', true, false), g('純崩', false, true), g('正常', false, false)];
    return { groups, baseId: groups[3].id };
}

export function isGroupsState(v: unknown): v is SkillGroupsState {
    const s = v as SkillGroupsState | null;
    if (!s || typeof s !== 'object' || !Array.isArray(s.groups) || typeof s.baseId !== 'string') return false;
    if (s.groups.length < 1 || s.groups.length > MAX_GROUPS) return false;
    const ok = s.groups.every(g => g && typeof g.id === 'string' && typeof g.name === 'string'
        && Array.isArray(g.conds)
        && g.conds.every(c => c && (c.side === 'self' || c.side === 'target')
            && typeof c.ccId === 'number' && typeof c.has === 'boolean'));
    return ok && s.groups.some(g => g.id === s.baseId);
}

// Ids compare after alias merging, so a stored 913 still matches 912 and back.
export function matchesGroup(self: number[], target: number[], g: SkillGroup): boolean {
    const has = (list: number[], id: number) => list.some(x => canonCC(x) === canonCC(id));
    return g.conds.every(c => has(c.side === 'self' ? self : target, c.ccId) === c.has);
}

export function addGroup(s: SkillGroupsState): SkillGroupsState {
    if (s.groups.length >= MAX_GROUPS) return s;
    const used = new Set(s.groups.map(g => g.name));
    let n = 1;
    while (used.has(`組別${n}`)) n++;
    return { ...s, groups: [...s.groups, { id: newId(), name: `組別${n}`, conds: [] }] };
}

export function removeGroup(s: SkillGroupsState, id: string): SkillGroupsState {
    if (s.groups.length <= 1 || !s.groups.some(g => g.id === id)) return s;
    const groups = s.groups.filter(g => g.id !== id);
    return { groups, baseId: s.baseId === id ? groups[groups.length - 1].id : s.baseId };
}

export function moveGroup(s: SkillGroupsState, from: number, to: number): SkillGroupsState {
    const n = s.groups.length;
    if (from === to || from < 0 || to < 0 || from >= n || to >= n) return s;
    const groups = [...s.groups];
    groups.splice(to, 0, groups.splice(from, 1)[0]);
    return { ...s, groups };
}

export interface SkillStats {
    casts: number; castsPerSec: number | null; castGapAvg: number | null; castGapMax: number | null;
    hits: number; damage: number; normalAvg: number | null; critAvg: number | null; critRate: number | null;
    max: number | null; dps: number | null;
    activeCasts: number; activeHits: number; activeHitRate: number | null;
}

interface Samples { hits: number; normalAvg: number | null; critAvg: number | null; critRate: number | null; max: number | null }

function samplesOf(hits: EntityDamage[]): Samples {
    const c = computeCritStats(hits);
    const n = c.critCount + c.normalCount;
    return {
        hits: n,
        normalAvg: c.normalCount ? c.normalAvg : null,
        critAvg: c.critCount ? c.critAvg : null,
        critRate: n ? c.rate : null,
        max: n ? Math.max(c.critCount ? c.critMax : 0, c.normalCount ? c.normalMax : 0) : null,
    };
}

export function skillStats(i: { hits: EntityDamage[]; castAts: number[]; excluded: Span[]; activeSec: number | null }): SkillStats {
    const { hits, castAts, excluded, activeSec } = i;
    const casts = castAts.length;
    let gapMax: number | null = null;
    for (let k = 1; k < casts; k++) gapMax = Math.max(gapMax ?? 0, castAts[k] - castAts[k - 1]);
    const damage = hits.reduce((a, d) => a + d.Damage, 0);
    const perSec = activeSec ? activeSec : null;
    const act = activeCounts(hits, castAts.map(At => ({ At })), excluded);
    return {
        casts,
        // Active casts over active seconds: both sides skip excluded time.
        castsPerSec: act.casts && perSec ? act.casts / perSec : null,
        castGapAvg: casts >= 2 ? (castAts[casts - 1] - castAts[0]) / (casts - 1) : null,
        castGapMax: gapMax,
        ...samplesOf(hits),
        damage,
        dps: perSec ? hits.reduce((a, d) => a + (isExcluded(d.At, excluded) ? 0 : d.Damage), 0) / perSec : null,
        activeCasts: act.casts, activeHits: act.hits, activeHitRate: act.rate,
    };
}

export interface GroupStats {
    id: string; hits: number; casts: number; normalAvg: number | null; critAvg: number | null;
    critRate: number | null; max: number | null; share: number; normalDiff: number | null; critDiff: number | null;
}

/** Index of the latest cast at or before `at` in sorted `castAts`, or -1. */
function lastCastIndex(castAts: number[], at: number): number {
    let lo = 0, hi = castAts.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (castAts[mid] <= at) lo = mid + 1; else hi = mid;
    }
    return lo - 1;
}

const ids = (cs: { CCId: number }[]) => cs.map(c => c.CCId);
const diff = (v: number | null, base: number | null) => (v === null || !base ? null : v / base - 1);

/** `casts` as a map (by skill id) matches each hit to its own skill's casts only. */
export function groupStats(hits: EntityDamage[], casts: number[] | Map<number, number[]>, s: SkillGroupsState, skillTotal: number): GroupStats[] {
    const rows = s.groups.map(g => {
        const matched = hits.filter(d => matchesGroup(ids(d.Conditions), ids(d.TargetConditions), g));
        const castIdx = new Set<string>();
        for (const d of matched) {
            const k = lastCastIndex(Array.isArray(casts) ? casts : casts.get(d.SkillId) ?? [], d.At);
            if (k >= 0) castIdx.add(Array.isArray(casts) ? `${k}` : `${d.SkillId}:${k}`);
        }
        const dmg = matched.reduce((a, d) => a + d.Damage, 0);
        return { g, st: samplesOf(matched), casts: castIdx.size, share: skillTotal > 0 ? dmg / skillTotal : 0 };
    });
    const base = rows.find(r => r.g.id === s.baseId);
    return rows.map(r => ({
        id: r.g.id, hits: r.st.hits, casts: r.casts,
        normalAvg: r.st.normalAvg, critAvg: r.st.critAvg, critRate: r.st.critRate, max: r.st.max,
        share: r.share,
        normalDiff: r === base ? null : diff(r.st.normalAvg, base?.st.normalAvg ?? null),
        critDiff: r === base ? null : diff(r.st.critAvg, base?.st.critAvg ?? null),
    }));
}

export function coverage(hits: EntityDamage[], side: CondSide, ccId: number): number {
    if (!hits.length) return 0;
    const want = canonCC(ccId);
    const n = hits.filter(d => (side === 'self' ? d.Conditions : d.TargetConditions).some(c => canonCC(c.CCId) === want)).length;
    return n / hits.length;
}

/** Coverage as a whole percent: floored, 100% only when exact, <1% for a tiny non-zero share. */
export function fmtCoverage(ratio: number): string {
    const p = Math.floor(ratio * 100 + 1e-9);
    if (ratio >= 1) return '100%';
    if (ratio > 0 && p < 1) return '<1%';
    return `${Math.min(p, 99)}%`;
}
