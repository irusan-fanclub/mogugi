import type { EntityConditionState } from '@/eventActor';
import { activeSeconds, type Span } from './activeDps';
import type { ResolveAttacker } from './conditionTimeline';
import { canonCC } from './effectTimeline';

// Segments closer than this are one refresh, not a gap.
export const MERGE_GAP_SEC = 0.05;

/** One continuous span of a status; by is the applier name, '' when unknown. */
export interface StatusSeg { a: number; b: number; by: string }

export function segmentsOf(
    history: EntityConditionState[],
    ccId: number,
    resolve: ResolveAttacker,
    endSec: number,
): StatusSeg[] {
    // Aliases (913 for 912 …) count as the id they merge into, like the battle tab.
    const want = canonCC(ccId);
    const raw: StatusSeg[] = [];
    let open: StatusSeg | null = null;
    for (const state of history) {
        const c = state.List.find(x => canonCC(x.CCId) === want);
        if (c && !open) {
            open = { a: state.At, b: endSec, by: c.AttackerId ? resolve(c.AttackerId).name : '' };
        } else if (!c && open) {
            open.b = state.At;
            raw.push(open);
            open = null;
        }
    }
    if (open) raw.push(open);
    const out: StatusSeg[] = [];
    for (const s of raw) {
        const last = out[out.length - 1];
        if (last && s.a - last.b <= MERGE_GAP_SEC) last.b = Math.max(last.b, s.b);
        else out.push({ ...s });
    }
    return out;
}

function clip(segs: StatusSeg[], win: Span): StatusSeg[] {
    const out: StatusSeg[] = [];
    for (const s of segs) {
        const a = Math.max(s.a, win[0]);
        const b = Math.min(s.b, win[1]);
        if (b > a) out.push({ a, b, by: s.by });
    }
    return out;
}

/** Spans between adjacent segments, minus invincible time; only those longer than MERGE_GAP_SEC. */
export function gapsOf(segs: StatusSeg[], win: Span, invincible: Span[]): Span[] {
    const cs = clip(segs, win);
    const out: Span[] = [];
    for (let i = 1; i < cs.length; i++) {
        let pieces: Span[] = [[cs[i - 1].b, cs[i].a]];
        for (const [x, y] of invincible) {
            pieces = pieces.flatMap(([a, b]): Span[] => {
                if (y <= a || x >= b) return [[a, b]];
                const r: Span[] = [];
                if (x > a) r.push([a, x]);
                if (y < b) r.push([y, b]);
                return r;
            });
        }
        for (const p of pieces) if (p[1] - p[0] > MERGE_GAP_SEC) out.push(p);
    }
    return out;
}

export interface StatusStats {
    n: number;
    covAll: number;
    covActive: number | null;
    maxGap: number | null;
    first: number | null;
}

export function statusStats(segs: StatusSeg[], win: Span, excluded: Span[], invincible: Span[]): StatusStats {
    const cs = clip(segs, win);
    const winLen = win[1] - win[0];
    let on = 0;
    let onExcluded = 0;
    for (const s of cs) {
        on += s.b - s.a;
        for (const [x, y] of excluded) onExcluded += Math.max(0, Math.min(s.b, y) - Math.max(s.a, x));
    }
    const denom = activeSeconds([win], excluded);
    const gaps = gapsOf(segs, win, invincible);
    return {
        n: cs.length,
        covAll: winLen > 0 ? on / winLen : 0,
        covActive: denom > 0 ? (on - onExcluded) / denom : null,
        maxGap: gaps.length ? Math.max(...gaps.map(g => g[1] - g[0])) : null,
        first: cs.length ? cs[0].a : null,
    };
}
