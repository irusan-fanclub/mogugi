<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { ChartData, ChartOpts, ChartSpec } from '@/lib/chartProtocol';
import type { ConditionPayload, StatusRow } from '@/desktop/windows/conditionPayload';
import { formatDuration, formatMinSec } from '@/lib/util';
import { fmtCoverage } from '@/lib/skillAnalysis';
import StatusIcon from './StatusIcon.vue';
import StatusPickerPopover, { type PickerSection } from './StatusPickerPopover.vue';

// spec, opts and range are part of the view contract; the provider recomputes win after a zoom.
const props = defineProps<{ spec?: ChartSpec; data: ChartData | null; opts?: ChartOpts; range?: { min: number; max: number } | null }>();
const emit = defineEmits<{
    opts: [patch: Partial<ChartOpts>];
    range: [range: { min: number; max: number } | null];
}>();

type SortKey = 'pick' | 'cov' | 'first' | 'name';
const SORTS: { key: SortKey; label: string }[] = [
    { key: 'pick', label: '依挑選順序' }, { key: 'cov', label: '依活躍覆蓋' },
    { key: 'first', label: '依首次出現' }, { key: 'name', label: '依名稱' },
];
const MIN_DRAG_PX = 8;

const payload = computed(() => props.data?.payload as ConditionPayload | undefined);
const sortKey = ref<SortKey>('pick');
const showGaps = ref(true);
const menuOpen = ref(false);

const nullsLast = (a: number | null, b: number | null, dir: 1 | -1) =>
    a === null ? (b === null ? 0 : 1) : b === null ? -1 : (a - b) * dir;
const sorted = computed<StatusRow[]>(() => {
    const rows = [...(payload.value?.rows ?? [])];
    if (sortKey.value === 'cov') rows.sort((a, b) => nullsLast(a.stats.covActive, b.stats.covActive, -1));
    else if (sortKey.value === 'first') rows.sort((a, b) => nullsLast(a.stats.first, b.stats.first, 1));
    else if (sortKey.value === 'name') rows.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
    return rows;
});

const origin = computed(() => payload.value?.fightStart ?? payload.value?.win?.[0] ?? 0);
const rel = (t: number) => formatMinSec(t - origin.value);
const dur = (s: number) => (s < 60 ? `${s.toFixed(1)}s` : formatMinSec(s));
const pct = (v: number | null) => (v === null ? '—' : `${(v * 100).toFixed(0)}%`);
const covClass = (v: number | null) => (v === null ? '' : v >= 0.6 ? 'ok' : v >= 0.4 ? 'warn' : 'err');

const winLen = computed(() => { const w = payload.value?.win; return w ? w[1] - w[0] : 0; });
const clipped = (a: number, b: number) => {
    const w = payload.value!.win!;
    const x = Math.max(a, w[0]), y = Math.min(b, w[1]);
    return y > x ? { left: `${((x - w[0]) / winLen.value) * 100}%`, width: `${((y - x) / winLen.value) * 100}%` } : null;
};
const boxes = (spans: [number, number][] | { a: number; b: number }[]) => (spans as ({ a: number; b: number } | [number, number])[])
    .map(s => (Array.isArray(s) ? { a: s[0], b: s[1], s } : { a: s.a, b: s.b, s }))
    .flatMap(o => { const st = clipped(o.a, o.b); return st ? [{ st, src: o.s }] : []; });

// Axis track width in px (fallback until measured); decides label edge alignment.
const axisEl = ref<HTMLElement>();
let axisRo: ResizeObserver | undefined;
const axisPx = ref(400);
watch(axisEl, el => {
    axisRo?.disconnect();
    if (!el || typeof ResizeObserver === 'undefined') return;
    axisRo = new ResizeObserver(() => { axisPx.value = el.clientWidth || axisPx.value; });
    axisRo.observe(el);
});
const ticks = computed(() => {
    const w = payload.value?.win;
    if (!w) return [];
    const len = winLen.value;
    const step = len > 200 ? 60 : len > 60 ? 15 : len > 20 ? 5 : 2;
    const out: { t: number; left: string; tx: string }[] = [];
    for (let t = origin.value + Math.ceil((w[0] - origin.value) / step) * step; t <= w[1]; t += step) {
        const px = ((t - w[0]) / len) * axisPx.value;
        const tx = px > axisPx.value - 24 ? '-100%' : px < 24 ? '0' : '-50%';
        out.push({ t, left: `${((t - w[0]) / len) * 100}%`, tx });
    }
    return out;
});

function pick(ccId: number) {
    const p = payload.value;
    if (!p) return;
    emit('opts', { pickEdit: { key: p.classKey, ids: [...p.rows.map(r => r.ccId), ccId], t: Date.now() } });
    menuOpen.value = false;
}
// Clearing this class's picks makes the battle tab's self CC list apply again.
function resetPicks() {
    const p = payload.value;
    if (p) emit('opts', { pickEdit: { key: p.classKey, ids: null, t: Date.now() } });
}
const pickerSections = computed<PickerSection[]>(() => [{
    key: 'all',
    items: (payload.value?.options ?? []).map(o => ({
        key: String(o.ccId), ccId: o.ccId, name: o.name, icon: o.icon,
        note: o.covActive === null ? '—' : fmtCoverage(o.covActive),
        tip: `${o.name}　活躍覆蓋 ${o.covActive === null ? '—' : fmtCoverage(o.covActive)}`,
    })),
}]);
function remove(ccId: number) {
    const p = payload.value;
    if (!p) return;
    emit('opts', { pickEdit: { key: p.classKey, ids: p.rows.map(r => r.ccId).filter(i => i !== ccId), t: Date.now() } });
}

const addBtn = ref<HTMLElement>();

// Drag-to-zoom on the timeline column; px are mapped through the track under the pointer.
const gridEl = ref<HTMLElement>();
const drag = ref<{ x0: number; x: number; left: number; width: number; win: [number, number] } | null>(null);
function onDown(e: PointerEvent) {
    const win = payload.value?.win;
    if (e.button !== 0 || !win) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    drag.value = { x0: e.clientX, x: e.clientX, left: r.left, width: r.width, win: [win[0], win[1]] };
}
const onMove = (e: PointerEvent) => { if (drag.value) drag.value.x = e.clientX; };
function onUp(e: PointerEvent) {
    const d = drag.value;
    drag.value = null;
    if (!d || d.width <= 0) return;
    const w = d.win;
    const a = Math.min(d.x0, e.clientX), b = Math.max(d.x0, e.clientX);
    if (b - a <= MIN_DRAG_PX) return;
    const f = (x: number) => w[0] + Math.max(0, Math.min(1, (x - d.left) / d.width)) * (w[1] - w[0]);
    emit('range', { min: f(a), max: f(b) });
}
const selStyle = computed(() => {
    const d = drag.value, g = gridEl.value?.getBoundingClientRect();
    if (!d || !g) return null;
    const a = Math.max(d.left, Math.min(d.x0, d.x)), b = Math.min(d.left + d.width, Math.max(d.x0, d.x));
    return { left: `${a}px`, width: `${Math.max(0, b - a)}px`, top: `${g.top}px`, height: `${g.height}px` };
});

onMounted(() => {
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
});
onBeforeUnmount(() => {
    axisRo?.disconnect();
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
});

const tip = ref<{ x: number; y: number; row: StatusRow; a: number; b: number; by: string } | null>(null);
const showTip = (e: MouseEvent, row: StatusRow, s: { a: number; b: number; by: string }) => {
    tip.value = { x: e.clientX ?? 0, y: e.clientY ?? 0, row, a: s.a, b: s.b, by: s.by };
};
</script>

<template>
  <div class="cond-view">
    <div v-if="!payload" class="waiting">等待主視窗…</div>
    <template v-else>
      <div class="head" data-test="head">
        <span class="player">{{ payload.player }}</span>
        <span class="dim">秘法：{{ payload.className }}（清單依秘法記住）</span>
        <span class="sp" />
        <span class="dim num">
          {{ payload.activeSec === null ? '活躍 —' : `活躍 ${formatDuration(payload.activeSec)}` }}／全場 {{ formatDuration(payload.rangeSec) }}
        </span>
      </div>
      <div class="tool">
        <span class="seg-sw">
          <span v-for="s in SORTS" :key="s.key" :class="{ on: sortKey === s.key }" :data-test="`sort-${s.key}`"
                @click="sortKey = s.key">{{ s.label }}</span>
        </span>
        <label><input v-model="showGaps" type="checkbox" data-test="gaps-toggle"> 標出斷掉的空檔</label>
        <span class="sp" />
        <button data-test="reset" @click="emit('range', null)">重設縮放</button>
      </div>
      <div class="lg">
        <span><i class="lg-inv" />無敵</span>
        <span><i class="lg-gap" />斷掉的空檔</span>
        <span>色塊顏色依狀態（跟戰鬥分頁時間軸同色），施加者看滑鼠提示</span>
      </div>
      <div ref="gridEl" class="grid">
        <div class="hd">狀態</div>
        <div ref="axisEl" class="hd axis-cell" data-test="axis" @pointerdown="onDown">
          <div v-if="payload.win" class="axis">
            <span v-for="t in ticks" :key="t.t" :style="{ left: t.left, transform: `translate(${t.tx}, -50%)` }">{{ rel(t.t) }}</span>
          </div>
        </div>
        <div class="hd num">次數</div>
        <div class="hd num" title="開著的時間／範圍時間">一般覆蓋</div>
        <div class="hd num" title="都扣掉 BOSS 無敵、自身死亡的時段">活躍覆蓋</div>
        <div class="hd num">最長斷</div>
        <div class="hd" />
        <div v-for="r in sorted" :key="r.ccId" class="r" data-test="row">
          <div class="nm">
            <StatusIcon :src="r.icon" :name="r.name" :size="16" />
            <span class="nmt" data-test="name" :title="r.name">{{ r.name }}</span>
          </div>
          <div class="tr" data-test="track" @pointerdown="onDown">
            <div v-if="!payload.win" class="nodata">沒有資料</div>
            <template v-else>
              <div v-for="(b, i) in boxes(payload.invincible)" :key="`i${i}`" class="inv" :style="b.st" />
              <div v-for="(b, i) in boxes(r.segs)" :key="`s${i}`" class="seg2" data-test="seg"
                   :style="{ ...b.st, background: r.color }"
                   @mouseenter="showTip($event, r, b.src as { a: number; b: number; by: string })"
                   @mousemove="showTip($event, r, b.src as { a: number; b: number; by: string })"
                   @mouseleave="tip = null" />
              <template v-if="showGaps">
                <div v-for="(b, i) in boxes(r.gaps)" :key="`g${i}`" class="gap" data-test="gap" :style="b.st" />
              </template>
            </template>
          </div>
          <div class="num" data-test="n">{{ r.stats.n }}</div>
          <div class="num" :class="covClass(r.stats.covAll)" data-test="cov-all">{{ pct(r.stats.covAll) }}</div>
          <div class="num" :class="covClass(r.stats.covActive)" data-test="cov-active">{{ pct(r.stats.covActive) }}</div>
          <div class="num" data-test="max-gap">{{ r.stats.maxGap === null ? '—' : dur(r.stats.maxGap) }}</div>
          <div class="eye" title="移除" data-test="rm" @click="remove(r.ccId)">✕</div>
        </div>
        <div v-if="payload.rows.length === 0" class="sect">
          還沒挑選狀態。按下方「+ 加狀態」從這個角色出現過的狀態裡挑，或按「重設」改用戰鬥分頁的自身 CC 清單。
        </div>
        <div class="sect addrow">
          <span ref="addBtn" class="add-btn" data-test="add-btn" @click="menuOpen = !menuOpen">+ 加狀態</span>
          <span>還有 {{ payload.options.length }} 個狀態出現過，沒有顯示</span>
          <span class="add-btn" data-test="picks-reset" title="清除這個秘法的挑選，改用戰鬥分頁的自身 CC 清單" @click="resetPicks">重設</span>
          <StatusPickerPopover v-if="menuOpen" :anchor="addBtn ?? null" :sections="pickerSections" caption="％ 為活躍覆蓋"
            :empty-text="payload.rows.length === 0 ? '這個角色沒有出現過狀態' : '全部都已加入'"
            @pick="(_s, o) => pick(Number(o.key))" @close="menuOpen = false" />
        </div>
      </div>
      <div v-if="selStyle" class="sel" :style="selStyle" />
      <div v-if="tip" class="tip" data-test="tip" :style="{ left: `${tip.x + 14}px`, top: `${tip.y + 12}px` }">
        <b>{{ tip.row.name }}</b><br>
        {{ rel(tip.a) }} → {{ rel(tip.b) }}　持續 {{ dur(tip.b - tip.a) }}<br>
        施加者：{{ tip.by || '未知' }}
      </div>
    </template>
  </div>
</template>

<style scoped>
.cond-view { display: flex; flex-direction: column; height: 100%; min-height: 0; overflow: auto; user-select: none; font-size: var(--fs-sm); }
.waiting { flex: 1; display: flex; align-items: center; justify-content: center; color: var(--c-text-dim); }
.sp { flex: 1; }
.dim { color: var(--c-text-dim); }
.num { font-family: var(--font-num); font-variant-numeric: tabular-nums; }
.head { display: flex; align-items: center; gap: 8px; padding: 4px 8px; border-bottom: 1px solid var(--c-line); flex-shrink: 0; }
.player { font-weight: 600; }
.tool { display: flex; align-items: center; gap: 8px; padding: 4px 8px; flex-shrink: 0; }
.tool label { color: var(--c-text-dim); cursor: pointer; display: flex; align-items: center; gap: 4px; }
.tool button {
    background: var(--c-surface-2); color: var(--c-text); border: 1px solid var(--c-line);
    border-radius: var(--radius); padding: 1px 8px; font: inherit; cursor: pointer;
}
.seg-sw { display: inline-flex; border: 1px solid var(--c-line); border-radius: var(--radius); overflow: hidden; }
.seg-sw span { padding: 1px 8px; color: var(--c-text-dim); cursor: pointer; }
.seg-sw span.on { background: var(--c-surface-2); color: var(--c-text); }
.lg { display: flex; gap: 12px; color: var(--c-text-dim); font-size: var(--fs-xs); padding: 0 8px 4px; flex-shrink: 0; }
.lg i { display: inline-block; width: 12px; height: 8px; margin-right: 4px; vertical-align: middle; }
.lg-inv { background: rgba(229, 83, 75, .35); }
.lg-gap { border-top: 1px dashed var(--c-text-dim); height: 0 !important; margin-bottom: 3px; }
.grid {
    display: grid; grid-template-columns: 132px 1fr 40px 60px 60px 56px 22px; position: relative;
    background: var(--c-bg-deep); border-top: 1px solid var(--c-line); flex-shrink: 0;
}
.hd { color: var(--c-text-dim); height: var(--row-h); display: flex; align-items: center; padding: 0 8px; white-space: nowrap; }
.hd.num { justify-content: flex-end; font-family: inherit; }
.axis-cell { padding: 0; position: relative; overflow: hidden; }
.axis { position: absolute; inset: 0; }
.axis span { position: absolute; top: 50%; transform: translate(-50%, -50%); font-size: var(--fs-xs); color: var(--c-text-dim); }
.r { display: contents; }
.r > div { height: 16px; display: flex; align-items: center; padding: 0 8px; border-top: 1px solid var(--c-lane-grid); }
.r:hover > div { background: var(--c-surface); }
.nm { gap: 4px; white-space: nowrap; overflow: hidden; }
.nmt { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: var(--fs-xs); color: var(--c-text-dim); }
.r .num { justify-content: flex-end; }
.num.ok { color: var(--c-ok); }
.num.warn { color: var(--c-warn); }
.num.err { color: var(--c-err); }
.r .tr { position: relative; padding: 0; }
.nodata { padding: 0 8px; color: var(--c-text-dim); opacity: .6; font-size: var(--fs-xs); }
.seg2 { position: absolute; top: 0; bottom: 0; opacity: .6; cursor: pointer; }
.seg2:hover { opacity: .9; }
.gap { position: absolute; top: 50%; height: 0; border-top: 1px dashed var(--c-text-dim); opacity: .8; pointer-events: none; }
.inv { position: absolute; top: 0; bottom: 0; background: rgba(229, 83, 75, .12); pointer-events: none; }
.r .eye { justify-content: center; color: var(--c-text-dim); cursor: pointer; padding: 0; }
.r .eye:hover { color: var(--c-err); }
.sect {
    grid-column: 1 / -1; height: var(--row-h); display: flex; align-items: center; gap: 8px; padding: 0 8px;
    color: var(--c-text-dim); border-top: 1px solid var(--c-lane-grid); position: relative;
}
.add-btn {
    display: inline-flex; align-items: center; padding: 0 6px; border: 1px dashed var(--c-line);
    border-radius: var(--radius); background: var(--c-surface); color: var(--c-text-dim); cursor: pointer;
}
.add-btn:hover { color: var(--c-accent); border-color: var(--c-accent); }
.sel {
    position: fixed; pointer-events: none; background: rgba(232, 163, 61, .15);
    border-left: 1px solid var(--c-accent); border-right: 1px solid var(--c-accent);
}
.tip {
    position: fixed; pointer-events: none; background: rgba(12, 12, 14, .96); border: 1px solid #555;
    border-radius: var(--radius); padding: 4px 8px; z-index: 9; white-space: nowrap;
}
.tip b { color: var(--c-accent); }
</style>
