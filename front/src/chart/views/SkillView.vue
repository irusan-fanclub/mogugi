<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { ChartData, ChartOpts, ChartSpec } from '@/lib/chartProtocol';
import type { SkillHit, SkillPayload } from '@/desktop/windows/skillPayload';
import { fmtCoverage, matchesGroup, type SkillGroupsState } from '@/lib/skillAnalysis';
import { ccIconUrl, formatDuration, formatMinSec, humanReadableNumber } from '@/lib/util';
import DVirtualList from '@/desktop/ui/DVirtualList.vue';
import SkillGroupsPanel from './SkillGroupsPanel.vue';
import StatusIcon from './StatusIcon.vue';

// The remaining view-contract props are unused here.
const props = defineProps<{ spec?: ChartSpec; data: ChartData | null; opts?: ChartOpts; range?: { min: number; max: number } | null }>();
const emit = defineEmits<{ opts: [opts: Partial<ChartOpts>]; range: [r: { min: number; max: number } | null] }>();

const ROW_HEIGHT = 28;
const DEBOUNCE_MS = 150;
const KEY_STEP = 20;
const SLOT_W = 24;
const SLOT_ICON = 18;
// Header floor per section, so its label, note and reset button fit above few columns.
const GROUP_MIN_W = 230;
// Sticky-left pane width; .fixed, the header and the list floor all derive from it.
const FIXED_W = 210;
// Skill column of the all-skills timeline, inside the same pane.
const SKILL_W = 150;
const HEAD_H = 40;
const GUTTER = 24;
const SPLIT_MIN = 80;
const SPLIT_BOTTOM_MIN = 120;
const SPLIT_DEFAULT = 0.45;

const payload = computed(() => props.data?.payload as SkillPayload | undefined);

// Edits go out debounced and flush on unmount/pagehide. After sending, payload values are
// ignored until one carries t >= our t (an echo or a newer stored edit that rejected ours).
function makeEdit<V>(o: {
    read: () => { v: V; t: number } | undefined; apply: (v: V) => void;
    make: (v: V, t: number) => Partial<ChartOpts>; busy?: () => boolean;
}) {
    let queued: { v: V } | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let pendingT: number | null = null;
    function sync() {
        const r = o.read();
        if (!r || queued || o.busy?.()) return;
        if (pendingT !== null) {
            if (r.t < pendingT) return;
            pendingT = null;
        }
        o.apply(r.v);
    }
    function send() {
        if (timer !== null) clearTimeout(timer);
        timer = null;
        const q = queued;
        if (!q) return;
        queued = null;
        pendingT = Date.now();
        emit('opts', o.make(q.v, pendingT));
    }
    return {
        sync,
        edit(v: V) {
            queued = { v };
            if (timer !== null) clearTimeout(timer);
            timer = setTimeout(send, DEBOUNCE_MS);
        },
        flush: send,
        dispose() {
            send();
        },
    };
}

// Upper block height as a ratio of the window, so it survives window resizes.
const winH = ref(window.innerHeight);
const clampH = (h: number) => Math.max(SPLIT_MIN, Math.min(h, winH.value - SPLIT_BOTTOM_MIN));
const ratio = ref(SPLIT_DEFAULT);
const topH = computed(() => clampH(ratio.value * winH.value));
const dragging = ref(false);
const splitEdit = makeEdit<number>({
    read: () => (typeof payload.value?.split === 'number' ? { v: payload.value.split, t: payload.value.splitT } : undefined),
    apply: v => { ratio.value = v; },
    make: (v, t) => ({ splitEdit: { ratio: v, t } }),
    busy: () => dragging.value,
});
function setTopH(h: number, save: boolean) {
    ratio.value = clampH(h) / winH.value;
    if (save) splitEdit.edit(ratio.value);
}
const topEl = ref<HTMLElement>();
let dragY = 0;
let dragH = 0;
let dragId = -1;
function onDown(e: PointerEvent) {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragging.value = true;
    dragId = e.pointerId;
    dragY = e.clientY;
    // The timeline's upper block may be shorter than its limit; drag from what is on screen.
    dragH = payload.value?.skills ? topEl.value?.offsetHeight || topH.value : topH.value;
}
function onMove(e: PointerEvent) {
    if (dragging.value && e.pointerId === dragId) setTopH(dragH + e.clientY - dragY, false);
}
function onUp(e: PointerEvent) {
    if (!dragging.value || e.pointerId !== dragId) return;
    dragging.value = false;
    setTopH(topH.value, true);
}
function onKey(e: KeyboardEvent) {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    setTopH(topH.value + (e.key === 'ArrowUp' ? -KEY_STEP : KEY_STEP), true);
}
function resetSplit() {
    setTopH(SPLIT_DEFAULT * winH.value, true);
}
const onWinResize = () => { winH.value = window.innerHeight; };

// Local copy so edits show at once; the stored state comes back with the next payload.
const local = ref<SkillGroupsState | null>(null);
const activeId = ref('');
const groupsEdit = makeEdit<SkillGroupsState>({
    read: () => (payload.value ? { v: payload.value.groups, t: payload.value.groupsT } : undefined),
    apply: v => { local.value = JSON.parse(JSON.stringify(v)); },
    make: (v, t) => ({ groupsEdit: { state: v, t } }),
});

const hidden = ref(new Set<string>());
const hiddenEdit = makeEdit<string[]>({
    read: () => (payload.value ? { v: payload.value.hiddenCc, t: payload.value.hiddenT } : undefined),
    apply: v => { hidden.value = new Set(v); },
    make: (v, t) => ({ hiddenEdit: { ids: v, t } }),
});
function setHidden(next: Set<string>) {
    hidden.value = next;
    hiddenEdit.edit([...next]);
}

watch(() => payload.value && [JSON.stringify(payload.value.groups), payload.value.groupsT].join('|'), groupsEdit.sync, { immediate: true });
watch(() => payload.value && [payload.value.split, payload.value.splitT].join('|'), splitEdit.sync, { immediate: true });
watch(() => payload.value && [payload.value.hiddenCc.join(','), payload.value.hiddenT].join('|'), hiddenEdit.sync, { immediate: true });

watch(local, s => {
    if (!s) return;
    if (!s.groups.some(g => g.id === activeId.value)) activeId.value = payload.value?.skills ? '' : s.baseId;
}, { immediate: true });

function onChange(next: SkillGroupsState) {
    local.value = next;
    groupsEdit.edit(next);
}
function flushAll() {
    groupsEdit.flush();
    splitEdit.flush();
    hiddenEdit.flush();
}
onMounted(() => {
    window.addEventListener('resize', onWinResize);
    window.addEventListener('pagehide', flushAll);
});
onBeforeUnmount(() => {
    window.removeEventListener('resize', onWinResize);
    window.removeEventListener('pagehide', flushAll);
    groupsEdit.dispose();
    splitEdit.dispose();
    hiddenEdit.dispose();
});

const activeGroup = computed(() => local.value?.groups.find(g => g.id === activeId.value));
const matches = (h: SkillHit) => !activeGroup.value
    || matchesGroup(h.cond.map(c => c.id), h.targetCond.map(c => c.id), activeGroup.value);

const onlyMatch = ref(false);
const shownHits = computed(() => (onlyMatch.value ? (payload.value?.hits ?? []).filter(matches) : payload.value?.hits ?? []));
const lit = (side: 'self' | 'target', id: number) => !!activeGroup.value?.conds.some(c => c.side === side && c.ccId === id);

interface Slot { side: 'self' | 'target'; id: number; name: string; tip: string; sep?: boolean }
const SIDE_LABEL = { target: '目標', self: '自身' } as const;
const hasCc = (h: SkillHit, side: 'self' | 'target', id: number) => (side === 'target' ? h.targetCond : h.cond).some(c => c.id === id);
const ccKey = (side: 'self' | 'target', id: number) => `${side}:${id}`;
const hideCol = (s: Slot) => setHidden(new Set(hidden.value).add(ccKey(s.side, s.id)));
const has = (h: SkillHit, s: Slot) => hasCc(h, s.side, s.id);

type CountMap = Map<number, { name: string; n: number }>;
function countCc(hits: SkillHit[]): Record<'self' | 'target', CountMap> {
    const count = { target: new Map() as CountMap, self: new Map() as CountMap };
    for (const h of hits) {
        for (const [side, list] of [['target', h.targetCond], ['self', h.cond]] as const) {
            const seen = new Set<number>();
            for (const c of list) {
                if (seen.has(c.id)) continue;
                seen.add(c.id);
                const e = count[side].get(c.id);
                if (e) e.n++;
                else count[side].set(c.id, { name: c.name, n: 1 });
            }
        }
    }
    return count;
}

// Columns follow the listed hits; the tooltip coverage uses all hits, like the picker.
const layout = computed(() => {
    const hits = shownHits.value;
    const all = payload.value?.hits ?? [];
    const count = countCc(hits);
    const total = hits === all ? count : countCc(all);
    const out: Slot[] = [];
    const groups: { side: 'self' | 'target'; slots: Slot[]; hiddenIds: string[]; sep: boolean; width: number; pad: number }[] = [];
    for (const side of ['target', 'self'] as const) {
        const sorted = [...count[side]].map(([id, e]) => ({ id, name: e.name, n: e.n }))
            .sort((a, b) => b.n - a.n || a.id - b.id);
        // Statuses on every hit get no column, unless the active group needs the highlight.
        const cand = sorted.filter(x => x.n !== hits.length || lit(side, x.id));
        const rest = cand.filter(x => !hidden.value.has(ccKey(side, x.id)) || lit(side, x.id));
        const hiddenIds = cand.filter(x => !rest.includes(x)).map(x => ccKey(side, x.id));
        const before = out.length;
        const mine: Slot[] = [];
        rest.forEach((x, i) => {
            const cov = (total[side].get(x.id)?.n ?? 0) / (all.length || 1);
            const slot: Slot = { side, id: x.id, name: x.name, tip: `${x.name}　覆蓋率 ${fmtCoverage(cov)}`, sep: i === 0 && before > 0 };
            out.push(slot);
            mine.push(slot);
        });
        if (!mine.length && !hiddenIds.length) continue;
        const width = Math.max(GROUP_MIN_W, mine.length * SLOT_W);
        groups.push({ side, slots: mine, hiddenIds, sep: before > 0, width, pad: width - mine.length * SLOT_W });
    }
    return { out, groups };
});
const resetSide = (g: { hiddenIds: string[] }) => setHidden(new Set([...hidden.value].filter(id => !g.hiddenIds.includes(id))));
const groups = computed(() => layout.value.groups);
const fixedW = computed(() => FIXED_W + (payload.value?.skills ? SKILL_W : 0));
const totalW = computed(() => fixedW.value + groups.value.reduce((n, g) => n + g.width, 0));

// The list scrolls both ways; the header follows its horizontal position.
const headEl = ref<HTMLElement>();
function syncX(e: Event) {
    const t = e.target as HTMLElement;
    if (headEl.value && t.dataset.vlist !== undefined) headEl.value.scrollLeft = t.scrollLeft;
}

const head = computed(() => {
    const p = payload.value;
    if (!p) return '';
    const active = p.activeSec === null ? '活躍 —' : `活躍 ${formatDuration(p.activeSec)}`;
    return `${p.header}　${active}／全場 ${formatDuration(p.rangeSec)}`;
});

// m:ss.s from the window's start; several hits often land within one second.
const relTime = (at: number) => {
    const d = Math.max(0, at - (payload.value?.startAt ?? at));
    return `${formatMinSec(d)}.${Math.floor((d * 10) % 10)}`;
};

const num = (v: number | null) => (v === null ? '-' : humanReadableNumber(v));
const fixed = (v: number | null, d: number) => (v === null ? '-' : v.toFixed(d));
const stats = computed(() => {
    const s = payload.value?.stats;
    if (!s) return [];
    return [
        ['施放', String(s.casts)],
        ['每秒施放（活躍）', fixed(s.castsPerSec, 2)],
        ['施放間隔（平均／最長）', s.castGapAvg === null || s.castGapMax === null ? '-' : `${s.castGapAvg.toFixed(2)}／${s.castGapMax.toFixed(2)} 秒`],
        ['命中', String(s.hits)],
        ['總傷害', num(s.damage)],
        ['非暴平均', num(s.normalAvg)],
        ['暴擊平均', num(s.critAvg)],
        ['爆擊率', s.critRate === null ? '-' : `${(s.critRate * 100).toFixed(1)}%`],
        ['最大', num(s.max)],
        ['DPS（活躍）', num(s.dps)],
        ['活躍施放', String(s.activeCasts)],
        ['活躍命中', String(s.activeHits)],
        ['活躍命中率', s.activeHitRate === null ? '-' : `${(s.activeHitRate * 100).toFixed(0)}%`],
    ] as [string, string][];
});
</script>

<template>
    <div class="skill">
        <template v-if="payload && local">
            <div ref="topEl" class="top" data-top :style="{ [payload.skills ? 'maxHeight' : 'height']: `${topH}px` }">
                <div class="head"><img v-if="payload.skillIcon" class="skill-icon" data-skill-icon :src="payload.skillIcon" width="24" height="24" alt="">{{ head }}</div>
                <div v-if="payload.stats" class="stats">
                    <div v-for="[k, v] in stats" :key="k" class="stat" data-stat>
                        <div class="k">{{ k }}</div>
                        <div class="v">{{ v }}</div>
                    </div>
                </div>
                <SkillGroupsPanel :state="local" :stats="payload.groupStats" :options="payload.options" :cond-info="payload.condInfo" :active-id="activeId" :compare="!payload.skills"
                    @change="onChange" @select="activeId = $event" />
                <label class="only"><input v-model="onlyMatch" type="checkbox" :disabled="!activeGroup" data-test="only-match"> 只看符合條件的</label>
            </div>
            <div class="splitter" :class="{ on: dragging }" data-splitter role="separator" aria-orientation="horizontal" tabindex="0" aria-label="調整上下區塊高度" :aria-valuemin="SPLIT_MIN" :aria-valuemax="Math.max(SPLIT_MIN, winH - SPLIT_BOTTOM_MIN)" :aria-valuenow="Math.round(topH)"
                @keydown="onKey"
                @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @pointercancel="onUp" @dblclick="resetSplit"><span class="grip" /></div>
            <div class="grid" data-grid @scroll.capture="syncX">
                <div ref="headEl" class="hscroll">
                    <div class="head-row" data-grid-head :style="{ minWidth: `${totalW + GUTTER}px`, height: `${HEAD_H}px` }">
                        <span class="fixed" :style="{ width: `${fixedW}px` }"><span class="c-time">時間</span><span v-if="payload.skills" class="c-skill" :style="{ width: `${SKILL_W}px` }">技能</span><span class="c-dmg">傷害</span><span class="c-crit" /></span>
                        <span v-for="g in groups" :key="g.side" class="hgroup" :class="{ sep: g.sep }" :style="{ width: `${g.width}px` }">
                            <span class="glabel">
                                {{ SIDE_LABEL[g.side] }}
                                <span class="note" data-hide-note>右鍵可以隱藏CC</span>
                                <button v-if="g.hiddenIds.length" class="reset" :data-reset-side="g.side" @click="resetSide(g)">重設（{{ g.hiddenIds.length }}）</button>
                            </span>
                            <span class="hcells">
                                <span v-for="s in g.slots" :key="s.id" class="cell" :class="{ sep: s.sep, colhl: lit(s.side, s.id) }" data-slot-head @contextmenu.prevent="hideCol(s)">
                                    <StatusIcon class="cc" :class="{ hl: lit(s.side, s.id) }" :src="ccIconUrl('', s.id)" :name="s.name" :title="s.tip" :size="SLOT_ICON" />
                                </span>
                            </span>
                        </span>
                    </div>
                </div>
                <DVirtualList class="list" :items="shownHits" :item-height="ROW_HEIGHT" :min-width="totalW" row-overflow>
                    <template #default="{ item }">
                        <div class="hit" :class="{ dim: !matches(item) }" data-hit>
                            <span class="fixed" :style="{ width: `${fixedW}px` }">
                                <span class="c-time time" data-time>{{ relTime(item.at) }}</span>
                                <span v-if="payload.skills" class="c-skill" data-skill :style="{ width: `${SKILL_W}px` }" :title="payload.skills[item.skillId]?.name">
                                    <img :src="payload.skills[item.skillId]?.icon" width="18" height="18" alt=""><span class="sname">{{ payload.skills[item.skillId]?.name }}</span>
                                </span>
                                <span class="c-dmg dmg" :class="{ delayed: item.delayed }" :title="item.delayed ? '追加傷害（非獨立攻擊）' : undefined">{{ item.damage }}</span>
                                <span class="c-crit crit">{{ item.crit ? '爆' : '' }}</span>
                            </span>
                            <template v-for="g in groups" :key="g.side">
                                <span v-for="s in g.slots" :key="s.id" class="cell" :class="{ sep: s.sep, colhl: lit(s.side, s.id) }" data-cell @contextmenu.prevent="hideCol(s)">
                                    <StatusIcon v-if="has(item, s)" class="cc" :class="{ hl: lit(s.side, s.id) }" :data-cc="s.side"
                                        :src="ccIconUrl('', s.id)" :name="s.name" :title="s.tip" :size="SLOT_ICON" />
                                    <span v-else class="dot" />
                                </span>
                                <span v-if="g.pad" class="gpad" :style="{ width: `${g.pad}px` }" />
                            </template>
                        </div>
                    </template>
                </DVirtualList>
            </div>
        </template>
        <p v-else class="waiting">等待主視窗…</p>
    </div>
</template>

<style scoped>
.skill { display: flex; flex-direction: column; height: 100vh; overflow: hidden; min-height: 0; color: var(--c-text); font-size: var(--fs-md); }
.top { flex: none; box-sizing: border-box; overflow: auto; padding: var(--space-3); }
.splitter { flex: none; height: 6px; display: flex; align-items: center; justify-content: center; cursor: row-resize; touch-action: none;
    border-top: 1px solid var(--c-line); border-bottom: 1px solid var(--c-line); background: var(--c-bg); }
.grip { width: 28px; height: 2px; border-radius: 1px; background: var(--c-text-dim); }
.splitter:hover, .splitter.on { border-color: var(--c-accent); }
.splitter:hover .grip, .splitter.on .grip { background: var(--c-accent); }
.head { display: flex; align-items: center; gap: var(--space-2); margin-bottom: var(--space-3); }
.skill-icon { flex: none; border-radius: 2px; }
.stats { display: grid; grid-template-columns: repeat(5, 1fr); gap: var(--space-2) var(--space-4); margin-bottom: var(--space-4); }
.stat .k { color: var(--c-text-dim); font-size: var(--fs-xs); }
.stat .v { font-family: var(--font-num); font-size: 16px; color: var(--c-number); }
.only { display: inline-flex; align-items: center; gap: var(--space-2); margin-top: var(--space-3); color: var(--c-text-dim); cursor: pointer; }
.grid { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.hscroll { flex: none; overflow: hidden; border-bottom: 1px solid var(--c-line); }
.list { flex: 1; min-height: 0; overflow: auto; }
.hit { display: flex; align-items: center; height: 100%; box-sizing: border-box; border-bottom: 1px solid var(--c-line); }
.head-row { display: flex; align-items: stretch; color: var(--c-text-dim); font-size: var(--fs-xs); box-sizing: border-box; }
.hit.dim .cell, .hit.dim .c-time, .hit.dim .c-skill, .hit.dim .c-dmg, .hit.dim .c-crit { opacity: 0.35; }
.fixed {
    position: sticky; left: 0; z-index: 1; flex: none; display: flex; align-items: center;
    box-sizing: border-box; padding-left: 12px; height: 100%; background: var(--c-bg);
}
.head-row .fixed { align-items: flex-end; padding-bottom: 4px; }
.reset { margin-left: 6px; padding: 0 4px; border: 1px solid var(--c-accent); border-radius: var(--radius); background: none; color: var(--c-accent); font-size: 10px; line-height: 12px; cursor: pointer; }
.note { margin-left: 6px; color: var(--c-text-dim); opacity: 0.7; }
.gpad { flex: none; }
.c-time { flex: none; width: 56px; font-variant-numeric: tabular-nums; }
.time { color: var(--c-text-dim); font-family: var(--font-num); }
.c-skill { flex: none; box-sizing: border-box; display: flex; align-items: center; gap: var(--space-2); min-width: 0; }
.c-skill img { flex: none; border-radius: 2px; }
.sname { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.c-dmg { flex: none; width: 110px; text-align: right; font-variant-numeric: tabular-nums; }
.c-crit { flex: none; width: 32px; text-align: center; }
.dmg { color: var(--c-number); font-family: var(--font-num); }
.dmg.delayed { color: var(--c-text-dim); }
.crit { color: var(--c-err); }
.hgroup { flex: none; display: flex; flex-direction: column; box-sizing: border-box; }
.hcells { display: flex; flex: 1; }
.glabel { box-sizing: border-box; height: 14px; line-height: 14px; font-size: 10px; padding-left: 4px; white-space: nowrap; display: flex; align-items: center; }
.cell { flex: none; width: 24px; box-sizing: border-box; align-self: stretch; display: flex; align-items: center; justify-content: center; }
.cell.sep, .hgroup.sep .glabel { border-left: 1px solid var(--c-text-dim); }
.cell.colhl { background: color-mix(in srgb, var(--c-accent) 14%, transparent); }
.dot { width: 4px; height: 4px; border-radius: 50%; background: var(--c-line); }
.cc { opacity: 0.8; border: 1px solid transparent; }
.cc.hl { opacity: 1; border-color: var(--c-accent); box-shadow: 0 0 0 1px var(--c-accent); }
.waiting { margin: auto; color: var(--c-text-dim); }
</style>
