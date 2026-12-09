import type { ChartSpec } from '@/lib/chartProtocol';
import { actorManager, condNameMap, raceNameMap, timeRangeMax, timeRangeMin } from '@/store';
import { activeSeconds, type Span } from '@/lib/activeDps';
import { arcanaTitle } from '@/lib/arcana';
import { canonCC } from '@/lib/effectTimeline';
import { statsWindow, type ResolveAttacker } from '@/lib/conditionTimeline';
import { loadSetting, saveSetting, settingsStorage } from '@/lib/settingsStorage';
import { loadSelfTracked } from '@/lib/ccTracking';
import { segmentsOf, gapsOf, statusStats, type StatusSeg, type StatusStats } from '@/lib/statusTimeline';
import { ccIconUrl, ccName as ccDisplayName, prettyEntityName } from '@/lib/util';
import { laneColorVar } from '../charts/dpsTimelineOption';
import { inTimeRange, playerBucket, rangeKey } from './hubSources';
import type { KindProvider } from './hubTypes';

export const STATUS_PICKS_KEY = 'statusTimeline.picks';
export const classKeyOf = (arcana: number | null) => (arcana === null ? 'none' : String(arcana));

export interface StatusRow {
    ccId: number; name: string; icon: string; color: string;
    segs: StatusSeg[]; gaps: Span[]; stats: StatusStats;
}
export interface StatusOption { ccId: number; name: string; icon: string; n: number; covActive: number | null }
export interface ConditionPayload {
    player: string;
    classKey: string;
    /** arcanaTitle(arcana), or 未判定 when the arcana is unknown. */
    className: string;
    win: Span | null;
    /** Fight start, the axis zero; null falls back to win[0]. */
    fightStart: number | null;
    rangeSec: number;
    activeSec: number | null;
    /** Clipped to win. */
    invincible: Span[];
    /** Stored pick order. */
    rows: StatusRow[];
    /** Seen in win, not picked, active coverage desc. */
    options: StatusOption[];
}

// Stored with the accepted edit time, so an older window's hello cannot roll it back.
interface StoredPicks { picks: Record<string, number[]>; t: number }
const isIds = (v: unknown): v is number[] => Array.isArray(v) && v.every(x => Number.isInteger(x));
const isStored = (v: unknown): v is StoredPicks => {
    if (typeof v !== 'object' || v === null) return false;
    const s = v as StoredPicks;
    return typeof s.t === 'number' && typeof s.picks === 'object' && s.picks !== null
        && Object.values(s.picks).every(isIds);
};
const readStored = (): StoredPicks => loadSetting<StoredPicks>(STATUS_PICKS_KEY, { picks: {}, t: 0 }, isStored);

const ccName = (id: number) => ccDisplayName(condNameMap.value, id);
const clipSpans = (spans: Span[], win: Span): Span[] => spans
    .map(([a, b]): Span => [Math.max(a, win[0]), Math.min(b, win[1])])
    .filter(([a, b]) => b > a);

/** One player's statuses picked per class; a selected target bounds the window to that player's hits on it. */
export const conditionProvider: KindProvider = (spec: ChartSpec, opts, env) => {
    if (spec.kind !== 'condition') return null;
    const { attackerId } = spec;
    const fight = env.fight();
    const history = fight.statusHistory(attackerId);
    const tid = env.targetId();
    const classKey = classKeyOf(fight.arcana(attackerId));

    const edit = opts.pickEdit;
    if (edit && Number.isFinite(edit.t) && edit.t > readStored().t && (edit.ids === null || isIds(edit.ids))) {
        const { [edit.key]: _old, ...rest } = readStored().picks;
        saveSetting(STATUS_PICKS_KEY, { picks: edit.ids === null ? rest : { ...rest, [edit.key]: edit.ids }, t: edit.t } satisfies StoredPicks);
    }
    const stored = readStored();
    // No stored picks falls back to the battle tab's self CC list (never written back);
    // an explicitly emptied list stays empty until 重設 deletes the key.
    const own = stored.picks[classKey];
    const picks = own ?? loadSelfTracked(settingsStorage);

    // Target-bounded window: first/last hit on the selected target (needs 2+ hits).
    const bucket = tid ? playerBucket(env.collector(attackerId), tid) : null;
    let start: number | null = null;
    let end: number | null = null;
    if (bucket) {
        const ds = inTimeRange(bucket.damages);
        if (ds.length >= 2) { start = ds[0].At; end = ds[ds.length - 1].At; }
    }
    const w = statsWindow(history, start, end, timeRangeMin.value, timeRangeMax.value);
    // An inverted window (stale range filter) counts as no window.
    const win: Span | null = w && w.end > w.start ? [w.start, w.end] : null;
    const fightStart = fight.span?.start ?? null;
    const excluded = fight.excluded(attackerId);
    const player = env.actorName(attackerId);
    const title = `狀態時間軸 - ${player}`;

    return {
        title,
        key: ['cond', history.length, history[0]?.At, history[history.length - 1]?.At, JSON.stringify(stored),
            classKey, picks.join(','), rangeKey(), tid, JSON.stringify(win), fightStart, JSON.stringify(fight.span),
            JSON.stringify(fight.invincible), JSON.stringify(excluded), fight.laneColorOrder.join(','), title].join('|'),
        build: (): ConditionPayload => {
            const resolve: ResolveAttacker = id => {
                const rid = actorManager.value.entityMap[id]?.ownerId || id;
                return { id: rid, name: prettyEntityName(actorManager.value.entityMap[rid], raceNameMap) || 'unknown' };
            };
            const invincible = win ? clipSpans(fight.invincible, win) : [];
            const emptyStats: StatusStats = { n: 0, covAll: 0, covActive: null, maxGap: null, first: null };
            const analyse = (ccId: number) => {
                const segs = win ? segmentsOf(history, ccId, resolve, win[1]) : [];
                return {
                    segs,
                    gaps: win ? gapsOf(segs, win, invincible) : [],
                    stats: win ? statusStats(segs, win, excluded, invincible) : emptyStats,
                };
            };
            const rows = picks.map((ccId): StatusRow => {
                // Same merged-id lookup as the battle tab's lanes.
                const canon = canonCC(ccId);
                const idx = fight.laneColorOrder.indexOf(canon);
                return {
                    ccId, name: ccName(ccId), icon: ccIconUrl('', ccId),
                    color: `var(${laneColorVar(idx >= 0 ? idx : canon)})`,
                    ...analyse(ccId),
                };
            });

            const options: StatusOption[] = [];
            if (win) {
                const picked = new Set(picks.map(canonCC));
                const seen = new Set<number>();
                for (const st of history) for (const c of st.List) if (!picked.has(canonCC(c.CCId))) seen.add(canonCC(c.CCId));
                for (const ccId of seen) {
                    const { stats } = analyse(ccId);
                    if (stats.n > 0) options.push({ ccId, name: ccName(ccId), icon: ccIconUrl('', ccId), n: stats.n, covActive: stats.covActive });
                }
                options.sort((a, b) => (b.covActive ?? -1) - (a.covActive ?? -1) || a.ccId - b.ccId);
            }
            return {
                player,
                classKey,
                className: fight.arcana(attackerId) === null ? '未判定' : arcanaTitle(fight.arcana(attackerId)),
                win,
                fightStart,
                rangeSec: win ? win[1] - win[0] : 0,
                activeSec: win ? activeSeconds([win], excluded) : null,
                invincible,
                rows,
                options,
            };
        },
    };
};
