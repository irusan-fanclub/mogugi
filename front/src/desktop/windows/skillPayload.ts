import type { EntityDamage } from '@/eventActor';
import type { ChartSpec } from '@/lib/chartProtocol';
import { condNameMap, actorManager, showPetSkills, timeRangeMax, timeRangeMin } from '@/store';
import { canonCC } from '@/lib/effectTimeline';
import { ccIconUrl, ccName, formatThousands } from '@/lib/util';
import { loadSetting, saveSetting } from '@/lib/settingsStorage';
import { castsOrHits, fightUses } from '@/lib/skillRows';
import { attributedSkillUses } from '@/lib/attribution';
import {
    defaultGroups, groupStats, isGroupsState, skillStats,
    type CondSide, type GroupStats, type SkillGroupsState, type SkillStats,
} from '@/lib/skillAnalysis';
import { inTimeRange, playerBucket, rangeKey, skillBucket } from './hubSources';
import type { KindProvider } from './hubTypes';

export const SKILL_GROUPS_KEY = 'skillAnalysis.groups';
export const SKILL_SPLIT_KEY = 'skillAnalysis.split';
export const SKILL_HIDDEN_KEY = 'skillAnalysis.hiddenCc';

/** Most recent hits sent per window; the rest would make every update megabytes of IPC. */
export const MAX_HITS = 5000;

export interface HitCond { id: number; name: string }
export interface SkillHit {
    at: number;
    skillId: number;
    /** Already formatted. */
    damage: string;
    crit: boolean;
    delayed: boolean;
    cond: HitCond[];
    targetCond: HitCond[];
}
export interface SkillCondOption { side: CondSide; ccId: number; name: string; icon: string; coverage: number }
export interface SkillPayload {
    /** Title, plus （最近 5000 筆，共 N 筆） when capped. */
    header: string;
    /** Null in the all-skills timeline. */
    skillIcon: string | null;
    /** Name and icon by skill id, for the all-skills timeline's skill column; null for one skill. */
    skills: Record<number, { name: string; icon: string }> | null;
    /** Hit times show relative to this: the manual range start, else the fight start. */
    startAt: number;
    activeSec: number | null;
    rangeSec: number;
    stats: SkillStats;
    /** Always the stored state. */
    groups: SkillGroupsState;
    groupStats: GroupStats[];
    /** Stored upper-block height ratio of the window, null until the user sets one. */
    split: number | null;
    /** Stored edit times, so the view can tell its own echo from a stale payload. */
    groupsT: number;
    splitT: number;
    hiddenT: number;
    /** Hidden CC columns as `${side}:${ccId}`, every skill window. */
    hiddenCc: string[];
    /** Every CC seen on these hits, both sides, coverage desc. */
    options: SkillCondOption[];
    /** Name and icon for every CC the stored groups reference, seen on these hits or not. */
    condInfo: Record<number, { name: string; icon: string }>;
    /** Newest MAX_HITS. */
    hits: SkillHit[];
}

// defaultGroups() makes fresh ids, so the unsaved fallback is made once.
let fallbackGroups: SkillGroupsState | null = null;

// Stored with the accepted edit time, so an older window's hello cannot roll it back after a reload.
// v 2 = the 吼崩 preset: groups saved before it (no v) are dropped once for the new default.
const GROUPS_V = 2;
interface StoredGroups { state: SkillGroupsState; t: number; v: typeof GROUPS_V }
const isStored = (v: unknown): v is StoredGroups => typeof v === 'object' && v !== null
    && (v as StoredGroups).v === GROUPS_V
    && typeof (v as StoredGroups).t === 'number' && isGroupsState((v as StoredGroups).state);

function readStored(): StoredGroups {
    return loadSetting<StoredGroups | null>(SKILL_GROUPS_KEY, null, isStored)
        ?? { state: (fallbackGroups ??= defaultGroups()), t: 0, v: GROUPS_V };
}

interface StoredSplit { ratio: number; t: number }
interface StoredHidden { ids: string[]; t: number }
const isSplit = (v: unknown): v is StoredSplit => typeof v === 'object' && v !== null
    && typeof (v as StoredSplit).t === 'number' && typeof (v as StoredSplit).ratio === 'number'
    && (v as StoredSplit).ratio > 0 && (v as StoredSplit).ratio < 1;
const isHidden = (v: unknown): v is StoredHidden => typeof v === 'object' && v !== null
    && typeof (v as StoredHidden).t === 'number' && Array.isArray((v as StoredHidden).ids);

const HIDDEN_ID = /^(self|target):\d+$/;
const MAX_HIDDEN = 500;
/** Only well-formed `side:id` strings, deduplicated and capped. */
export const cleanHiddenIds = (ids: unknown[]): string[] => [...new Set(ids.filter((x): x is string => typeof x === 'string' && HIDDEN_ID.test(x)))].slice(0, MAX_HIDDEN);

const condName = (id: number) => ccName(condNameMap.value, id);
// Aliases show as the id they merge into, like the battle tab.
const condList = (list: { CCId: number }[]) => [...new Set(list.map(c => canonCC(c.CCId)))].map(id => ({ id, name: condName(id) }));

// One pass counts the hits carrying each (side, ccId), once per hit.
function optionsOf(hits: EntityDamage[]): SkillCondOption[] {
    const counts: Record<CondSide, Map<number, number>> = { self: new Map(), target: new Map() };
    for (const d of hits) {
        for (const side of ['self', 'target'] as const) {
            const m = counts[side];
            for (const id of new Set((side === 'self' ? d.Conditions : d.TargetConditions).map(x => canonCC(x.CCId)))) m.set(id, (m.get(id) ?? 0) + 1);
        }
    }
    const out: SkillCondOption[] = [];
    for (const side of ['self', 'target'] as const) {
        for (const [ccId, n] of counts[side]) {
            out.push({ side, ccId, name: condName(ccId), icon: ccIconUrl('', ccId), coverage: n / hits.length });
        }
    }
    return out.sort((a, b) => b.coverage - a.coverage);
}

/** Cast times of one skill within the fight window and the manual range; hits stand in when none. */
export function skillCastAts(
    uses: { SkillId: number; At: number }[], skillId: number,
    span: { start: number; end: number } | null | undefined,
    lo: number | null, hi: number | null, hits: EntityDamage[],
): number[] {
    const own = fightUses(uses.filter(u => u.SkillId === skillId), span)
        .filter(u => lo === null || hi === null || (u.At >= lo && u.At <= hi));
    return castsOrHits(own, hits).map(u => u.At);
}

/** Cast times per skill that has hits, under the same rules as skillCastAts. */
export function castAtsBySkill(
    uses: { SkillId: number; At: number }[], span: { start: number; end: number } | null | undefined,
    lo: number | null, hi: number | null, hits: EntityDamage[],
): Map<number, number[]> {
    const hitsOf = Map.groupBy(hits, d => d.SkillId);
    const usesOf = Map.groupBy(uses, u => u.SkillId);
    return new Map([...hitsOf].map(([id, list]) => [id, skillCastAts(usesOf.get(id) ?? [], id, span, lo, hi, list)]));
}

const skillIconUrl = (id: number) => `/icons/skill/${id}.png`;

export const skillProvider: KindProvider = (spec: ChartSpec, opts, env) => {
    if (spec.kind !== 'skill') return null;
    const { attackerId, targetId, skillId } = spec;

    const edit = opts.groupsEdit;
    if (edit && Number.isFinite(edit.t) && edit.t > readStored().t && isGroupsState(edit.state)) {
        saveSetting(SKILL_GROUPS_KEY, { state: edit.state, t: edit.t, v: GROUPS_V } satisfies StoredGroups);
    }
    const groups = readStored().state;

    const splitNow = loadSetting<StoredSplit | null>(SKILL_SPLIT_KEY, null, isSplit);
    const se = opts.splitEdit;
    if (se && Number.isFinite(se.t) && se.t > (splitNow?.t ?? 0) && isSplit(se)) {
        saveSetting(SKILL_SPLIT_KEY, { ratio: se.ratio, t: se.t } satisfies StoredSplit);
    }
    const splitStored = loadSetting<StoredSplit | null>(SKILL_SPLIT_KEY, null, isSplit);
    const split = splitStored?.ratio ?? null;

    const hiddenNow = loadSetting<StoredHidden | null>(SKILL_HIDDEN_KEY, null, isHidden);
    const he = opts.hiddenEdit;
    if (he && Number.isFinite(he.t) && he.t > (hiddenNow?.t ?? 0) && isHidden(he)) {
        saveSetting(SKILL_HIDDEN_KEY, { ids: cleanHiddenIds(he.ids), t: he.t } satisfies StoredHidden);
    }
    const hiddenStored = loadSetting<StoredHidden | null>(SKILL_HIDDEN_KEY, null, isHidden);
    const hiddenCc = cleanHiddenIds(hiddenStored?.ids ?? []);
    const groupsT = readStored().t;

    const dc = env.collector(attackerId);
    const { damages, sum } = skillId === undefined ? playerBucket(dc, targetId) : skillBucket(dc, targetId, skillId);
    // Same pet filter as the skill table, so the row and this window agree.
    const showPet = showPetSkills.value;
    const hits = inTimeRange(showPet ? damages : damages.filter(d => d.PetId === ''));
    const lo = timeRangeMin.value, hi = timeRangeMax.value;
    // The window's own target, not the battle tab's current selection.
    const fight = env.fight().forTarget(targetId);
    const uses = attributedSkillUses(attackerId, Object.values(actorManager.value.entityMap));
    const bySkill = skillId === undefined ? castAtsBySkill(uses, fight.span, lo, hi, hits) : null;
    const castAts = bySkill ? [...bySkill.values()].flat().sort((a, b) => a - b)
        : skillCastAts(uses, skillId!, fight.span, lo, hi, hits);
    const activeSec = fight.activeSec(attackerId);
    const excluded = fight.excluded(attackerId);
    const rangeSec = lo !== null && hi !== null ? hi - lo : fight.span ? fight.span.end - fight.span.start : 0;
    const title = skillId === undefined ? `技能時間軸（${env.actorName(attackerId)}）`
        : `單一技能分析（${env.actorName(attackerId)}：${env.skillName(skillId)}）`;

    return {
        title,
        key: ['skill', showPet, JSON.stringify(groups), groupsT, split, splitStored?.t,  hiddenStored?.t, hiddenCc.join(','), hits.length, sum, hits[0]?.At, hits[hits.length - 1]?.At,
            castAts.length, castAts[castAts.length - 1], rangeKey(), rangeSec, fight.span?.start, activeSec,
            JSON.stringify(excluded), title].join('|'),
        build: (): SkillPayload => {
            const stats = skillStats({ hits, castAts, excluded, activeSec });
            const sorted = bySkill ? [...hits].sort((a, b) => a.At - b.At) : hits;
            const shown = sorted.length > MAX_HITS ? sorted.slice(sorted.length - MAX_HITS) : sorted;
            return {
                header: hits.length > MAX_HITS ? `${title}（最近 ${MAX_HITS} 筆，共 ${hits.length} 筆）` : title,
                skillIcon: skillId === undefined ? null : skillIconUrl(skillId),
                skills: bySkill && Object.fromEntries([...bySkill.keys()].map(id => [id, { name: env.skillName(id), icon: skillIconUrl(id) }])),
                startAt: lo ?? fight.span?.start ?? sorted[0]?.At ?? 0,
                activeSec,
                rangeSec,
                stats,
                groups,
                split,
                hiddenCc,
                groupsT,
                splitT: splitStored?.t ?? 0,
                hiddenT: hiddenStored?.t ?? 0,
                groupStats: groupStats(hits, bySkill ?? castAts, groups, stats.damage),
                options: optionsOf(hits),
                condInfo: Object.fromEntries(groups.groups.flatMap(g => g.conds).map(x => [x.ccId, { name: condName(x.ccId), icon: ccIconUrl('', x.ccId) }])),
                hits: shown.map(d => ({
                    at: d.At,
                    skillId: d.SkillId,
                    damage: formatThousands(d.Damage),
                    crit: d.IsCritical,
                    delayed: d.IsDelayed,
                    cond: condList(d.Conditions),
                    targetCond: condList(d.TargetConditions),
                })),
            };
        },
    };
};
