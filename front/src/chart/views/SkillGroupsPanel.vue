<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue';
import {
    MAX_GROUPS, addGroup, fmtCoverage, moveGroup, removeGroup,
    type CondSide, type GroupCond, type GroupStats, type SkillGroup, type SkillGroupsState,
} from '@/lib/skillAnalysis';
import type { SkillCondOption, SkillPayload } from '@/desktop/windows/skillPayload';
import { ccIconUrl, humanReadableNumber } from '@/lib/util';
import StatusIcon from './StatusIcon.vue';
import StatusPickerPopover, { type PickerItem, type PickerSection } from './StatusPickerPopover.vue';

/** compare false: no numbers table, so no base group either. */
const props = withDefaults(defineProps<{ state: SkillGroupsState; stats: GroupStats[]; options: SkillCondOption[]; condInfo?: SkillPayload['condInfo']; activeId: string; compare?: boolean }>(), { compare: true, condInfo: undefined });
const emit = defineEmits<{ change: [state: SkillGroupsState]; select: [id: string] }>();

const SIDE_LABEL: Record<CondSide, string> = { self: '自身', target: '目標' };
const statOf = computed(() => new Map(props.stats.map(s => [s.id, s])));
// Without the table a second click on the card clears the selection; its controls only select.
function onCard(e: MouseEvent, id: string) {
    const control = (e.target as Element).closest('.cond, .add, .hd');
    emit('select', !props.compare && id === props.activeId && !control ? '' : id);
}
const base = (id: string) => id === props.state.baseId;

function patch(id: string, fn: (g: SkillGroup) => SkillGroup) {
    emit('change', { ...props.state, groups: props.state.groups.map(g => (g.id === id ? fn(g) : g)) });
}
const setConds = (id: string, fn: (c: GroupCond[]) => GroupCond[]) => patch(id, g => ({ ...g, conds: fn(g.conds) }));

const condName = (c: GroupCond) => props.condInfo?.[c.ccId]?.name ?? props.options.find(o => o.side === c.side && o.ccId === c.ccId)?.name ?? `#${c.ccId}`;
const condIcon = (c: GroupCond) => props.condInfo?.[c.ccId]?.icon || props.options.find(o => o.side === c.side && o.ccId === c.ccId)?.icon || ccIconUrl('', c.ccId);
const hasCond = (g: SkillGroup, o: SkillCondOption) => g.conds.some(c => c.side === o.side && c.ccId === o.ccId);

function addCond(id: string, o: SkillCondOption) {
    menuFor.value = null;
    setConds(id, cs => (cs.some(c => c.side === o.side && c.ccId === o.ccId) ? cs : [...cs, { side: o.side, ccId: o.ccId, has: true }]));
}
const toggleCond = (id: string, i: number) => setConds(id, cs => cs.map((c, k) => (k === i ? { ...c, has: !c.has } : c)));
const removeCond = (id: string, i: number) => setConds(id, cs => cs.filter((_, k) => k !== i));

const sections = computed(() => (['self', 'target'] as const).map(side => ({ side, items: props.options.filter(o => o.side === side) })));
const menuFor = ref<string | null>(null);
const anchor = ref<HTMLElement | null>(null);
function toggleMenu(id: string, e: MouseEvent) {
    if (menuFor.value === id) { menuFor.value = null; return; }
    anchor.value = e.currentTarget as HTMLElement;
    menuFor.value = id;
}
const pickSections = (g: SkillGroup): PickerSection[] => sections.value.map(sec => ({
    key: sec.side, label: SIDE_LABEL[sec.side],
    items: sec.items.map(o => ({
        key: o.side + o.ccId, ccId: o.ccId, name: o.name, icon: o.icon || ccIconUrl('', o.ccId),
        note: fmtCoverage(o.coverage), tip: `${o.name}　覆蓋率 ${fmtCoverage(o.coverage)}`, used: hasCond(g, o),
    })),
}));
const onPick = (id: string, side: string, item: PickerItem) => {
    const o = props.options.find(x => x.side === side && x.ccId === item.ccId);
    if (o) addCond(id, o);
};

// Rename: double click swaps the title for an input; Enter or blur commits, Esc cancels.
const editing = ref<string | null>(null);
const draft = ref('');
async function startEdit(g: SkillGroup) {
    editing.value = g.id;
    draft.value = g.name;
    await nextTick();
    (document.querySelector('[data-test=name-input]') as HTMLInputElement | null)?.focus();
}
function commitEdit() {
    const id = editing.value;
    editing.value = null;
    const name = draft.value.trim();
    if (id && name) patch(id, g => (g.name === name ? g : { ...g, name }));
}

// Pointer drag on the handle; the drop column is whatever is under the pointer on release.
const dragFrom = ref<number | null>(null);
const overIdx = ref<number | null>(null);
function colIndexAt(e: PointerEvent): number | null {
    const hit = document.elementFromPoint?.(e.clientX, e.clientY) ?? null;
    const col = (hit?.closest('[data-gidx]') ?? (e.target as Element | null)?.closest?.('[data-gidx]')) as HTMLElement | null;
    return col ? Number(col.dataset.gidx) : null;
}
function onMove(e: PointerEvent) { overIdx.value = colIndexAt(e); }
function endDrag(e: PointerEvent | null) {
    const from = dragFrom.value;
    const to = e ? colIndexAt(e) : null;
    dragFrom.value = overIdx.value = null;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', endDrag);
    window.removeEventListener('pointercancel', cancelDrag);
    if (from === null || to === null) return;
    const next = moveGroup(props.state, from, to);
    if (next !== props.state) emit('change', next);
}
function cancelDrag() { endDrag(null); }
function startDrag(e: PointerEvent, i: number) {
    e.preventDefault();
    dragFrom.value = i;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', cancelDrag);
}
onBeforeUnmount(cancelDrag);

const fmtNum = (v: number | null) => (v === null ? '—' : humanReadableNumber(v));
const fmtPct = (v: number | null, digits = 0) => (v === null ? '—' : `${(v * 100).toFixed(digits)}%`);
function fmtDiff(d: number | null): string {
    if (d === null) return '—';
    const p = Math.round(d * 100) || 0;
    return `${p > 0 ? '+' : ''}${p}%`;
}
const diffClass = (d: number | null) => (d === null || Math.round(d * 100) === 0 ? '' : d > 0 ? 'up' : 'down');

const rows = [
    { label: '命中', val: (s: GroupStats) => String(s.hits) },
    { label: '施放', val: (s: GroupStats) => String(s.casts) },
    { label: '非暴平均', val: (s: GroupStats) => fmtNum(s.normalAvg), diff: (s: GroupStats) => s.normalDiff },
    { label: '暴擊平均', val: (s: GroupStats) => fmtNum(s.critAvg), diff: (s: GroupStats) => s.critDiff },
    { label: '爆擊率', val: (s: GroupStats) => fmtPct(s.critRate, 1) },
    { label: '最大', val: (s: GroupStats) => fmtNum(s.max) },
    { label: '占總傷害', val: (s: GroupStats) => fmtPct(s.share) },
];
</script>

<template>
    <div class="groups">
        <div class="flabel">組別（拖曳 ⠿ 排序；點組別來選取{{ compare ? '；「基準」那組是比較的對象' : '，再點一次取消' }}）</div>
        <div class="grp">
            <div v-for="(g, gi) in state.groups" :key="g.id" data-test="group" :data-gidx="gi" class="gb"
                :class="{ on: g.id === activeId, drag: dragFrom === gi, over: overIdx === gi && dragFrom !== gi }"
                @click="onCard($event, g.id)">
                <div class="gh">
                    <span class="gl" data-test="group-title">
                        <span class="hd" data-test="handle" title="拖曳排序" @pointerdown.stop="startDrag($event, gi)">⠿</span>
                        <input v-if="editing === g.id" v-model="draft" data-test="name-input" class="name-input"
                            @click.stop @keydown.enter="commitEdit" @keydown.esc="editing = null" @blur="commitEdit" />
                        <span v-else data-test="group-name" class="gname" @dblclick="startEdit(g)">{{ g.name }}</span>
                    </span>
                    <span class="gr">
                        <template v-if="compare">
                            <span v-if="base(g.id)" class="base on">基準</span>
                            <span v-else class="base" data-test="set-base" @click="emit('change', { ...state, baseId: g.id })">設為基準</span>
                        </template>
                        <span v-if="state.groups.length > 1" class="rm" data-test="group-rm" title="刪除組別"
                            @click.stop="emit('change', removeGroup(state, g.id))">✕</span>
                    </span>
                </div>
                <div class="conds">
                    <span v-for="(c, ci) in g.conds" :key="c.side + c.ccId" class="cond" :class="c.has ? 'has' : 'not'" data-test="cond"
                        @click="toggleCond(g.id, ci)">
                        <span class="side">{{ SIDE_LABEL[c.side] }}</span><StatusIcon :src="condIcon(c)" :name="condName(c)" data-test="cond-icon" />
                        <span class="st">{{ c.has ? '有' : '沒有' }}</span>
                        <span class="crm" data-test="cond-rm" @click.stop="removeCond(g.id, ci)">×</span>
                    </span>
                    <span class="add">
                        <span class="addc" data-test="add-cond" @click="toggleMenu(g.id, $event)">+ 條件</span>
                        <StatusPickerPopover v-if="menuFor === g.id" :anchor="anchor" :sections="pickSections(g)" empty-text="沒有可選的狀態" caption="％ 為命中覆蓋率"
                            @pick="(side, item) => onPick(g.id, side, item)" @close="menuFor = null" />
                    </span>
                </div>
            </div>
            <button class="addg" data-test="add-group" :disabled="state.groups.length >= MAX_GROUPS"
                @click="emit('change', addGroup(state))">+ 組別</button>
        </div>
        <table v-if="compare" class="cmp" data-test="cmp">
            <thead>
                <tr>
                    <th></th>
                    <th v-for="g in state.groups" :key="g.id" data-test="cmp-head" class="sel" :class="{ on: g.id === activeId }"
                        @click="emit('select', g.id)">
                        <span class="gname">{{ g.name }}</span><span v-if="base(g.id)" class="bt">基準</span>
                    </th>
                </tr>
            </thead>
            <tbody>
                <tr v-for="r in rows" :key="r.label">
                    <td>{{ r.label }}</td>
                    <td v-for="g in state.groups" :key="g.id">
                        <template v-if="statOf.get(g.id)">
                            {{ r.val(statOf.get(g.id)!) }}
                            <span v-if="r.diff && !base(g.id)" data-test="diff" class="diff" :class="diffClass(r.diff(statOf.get(g.id)!))">{{ fmtDiff(r.diff(statOf.get(g.id)!)) }}</span>
                        </template>
                    </td>
                </tr>
            </tbody>
        </table>
    </div>
</template>

<style scoped>
.groups { color: var(--c-text); font-size: var(--fs-md); }
.flabel { color: var(--c-text-dim); font-size: var(--fs-xs); margin-bottom: var(--space-3); }
.grp { display: flex; gap: var(--space-3); flex-wrap: wrap; margin-bottom: var(--space-3); }
.gb { border: 1px solid var(--c-line); border-radius: var(--radius); padding: var(--space-3); background: var(--c-surface); min-width: 200px; cursor: pointer; }
.gb.on { border-color: var(--c-accent); }
.gb.drag { opacity: 0.4; }
.gb.over { box-shadow: -3px 0 0 var(--c-share); }
.gh { display: flex; justify-content: space-between; align-items: center; margin-bottom: var(--space-2); gap: var(--space-3); }
.gl { display: inline-flex; align-items: center; }
.cmp th.sel { cursor: pointer; }
.cmp th.sel.on { color: var(--c-accent); }
.hd { cursor: grab; color: var(--c-text-dim); padding-right: var(--space-2); touch-action: none; }
.gname { color: var(--c-text); }
.name-input { background: transparent; border: 1px solid var(--c-line); border-radius: var(--radius); color: var(--c-text); font: inherit; width: 110px; }
.gr { display: inline-flex; align-items: center; gap: var(--space-3); }
.base { font-size: 10px; border-radius: var(--radius); padding: 0 5px; cursor: pointer; color: var(--c-text-dim); border: 1px solid var(--c-line); }
.base.on { color: var(--c-bg); background: var(--c-share); border-color: var(--c-share); cursor: default; }
.rm, .crm { color: var(--c-text-dim); cursor: pointer; }
.rm:hover, .crm:hover { color: var(--c-text); }
.conds { display: flex; flex-wrap: wrap; gap: var(--space-3); align-items: center; }
.cond { display: inline-flex; align-items: center; gap: var(--space-3); background: var(--c-surface-2); border: 1px solid var(--c-line); border-radius: 14px; padding: 3px 4px 3px 8px; cursor: pointer; user-select: none; }
.side { font-size: 10px; color: var(--c-text-dim); border: 1px solid var(--c-line); border-radius: var(--radius); padding: 0 3px; margin-right: var(--space-2); }
.st { font-size: var(--fs-xs); border-radius: 10px; padding: 1px 8px; }
.cond.has .st { background: color-mix(in srgb, var(--c-ok) 20%, transparent); color: var(--c-ok); }
.cond.not .st { background: color-mix(in srgb, var(--c-err) 20%, transparent); color: var(--c-err); }
.crm { padding: 0 var(--space-2); }
.add { position: relative; }
.addc { display: inline-block; border: 1px dashed var(--c-line); border-radius: 14px; padding: 3px 10px; color: var(--c-text-dim); cursor: pointer; }
.addg { border: 1px dashed var(--c-line); border-radius: var(--radius); padding: var(--space-3) var(--space-4); color: var(--c-text-dim); background: transparent; cursor: pointer; align-self: center; font: inherit; }
.addg:disabled { opacity: 0.4; cursor: not-allowed; }
.cmp { width: 100%; border-collapse: collapse; margin-top: var(--space-3); font-family: var(--font-num); }
.cmp th, .cmp td { padding: var(--space-2) var(--space-4); text-align: right; border-bottom: 1px solid var(--c-line); }
.cmp th:first-child, .cmp td:first-child { text-align: left; color: var(--c-text-dim); font-family: var(--font-ui); }
.cmp th { font-weight: normal; color: var(--c-text-dim); font-size: var(--fs-sm); font-family: var(--font-ui); }
.bt { font-size: 10px; color: var(--c-share); margin-left: var(--space-2); }
.diff { font-size: var(--fs-xs); color: var(--c-text-dim); margin-left: var(--space-2); }
.diff.up { color: var(--c-ok); }
.diff.down { color: var(--c-err); }
</style>
