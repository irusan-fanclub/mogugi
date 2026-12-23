<script lang="ts">
export interface ArcanaSkill { id: string; name: string; rank: number }
</script>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ownerProfile } from '@/protocols';
import { farmText, skillRankLabel, type FarmRecord } from '@/lib/characterInfo';
import { slotLabel } from '@/lib/equipBoard';
import { isDimmed, type GearGroup, type GearRow } from '@/lib/gearModel';
import { statRows } from '@/lib/gearStats';
import { FOLDED_LISTS } from '@/vendor/gear/folds.js';
import type { Tip } from '@/lib/itemTooltip';
import ItemTip from '../../ui/ItemTip.vue';
import FoldedList from './FoldedList.vue';
import StatLines from './StatLines.vue';

// The full content of the selected source: a row (worn slot, rune, totem) or a whole group.
const props = defineProps<{
    row?: GearRow;
    group?: GearGroup;
    /** Tooltip of the worn item, when the source is one. */
    tip: Tip | null;
    /** Tooltips of the totems, by row key. */
    totemTips?: Record<string, Tip | null>;
    /** The totems were read, so an empty list means none. */
    totemsRead?: boolean;
    farm: FarmRecord | null;
    skills: ArcanaSkill[] | null;
    runes: ownerProfile['ogham'];
    /** A snapshot or equipment arrived, so an empty slot holds nothing. */
    worn: boolean;
}>();

const kind = computed(() => props.group?.id ?? props.row!.key.split(':')[0]);
const rune = computed(() => props.runes?.find(r => r.slot === props.row?.slot));
const farmLine = computed(() => farmText(props.farm));
const title = computed(() => {
    const { group, row } = props;
    if (group) return group.label;
    if (row!.name !== null) return row!.name;
    if (row!.slot !== undefined) return `歐甘符文 ${row!.slot}`;
    return row!.pocket !== undefined ? slotLabel(row!.pocket) : row!.label;
});
/** A farm row is its model or house slot, which the name of the module already tells in full. */
function lineName(r: GearRow): string {
    if (kind.value === 'farm') return r.name ?? '農場';
    if (kind.value === 'totem') return r.name ?? r.label;
    return [r.label, r.name].filter(Boolean).join('　');
}
/** The name of a house slot ends in its effect, like `第 1 格：力量 +5`. */
const SLOT_EFFECT = /^(.+)：(.+?)\s*([+-][\d.]+%?)$/;
function line(r: GearRow) {
    const slot = r.pet ? SLOT_EFFECT.exec(lineName(r)) : null;
    // A farm row that is out says why instead of its stats.
    const stats = r.pet || (kind.value === 'farm' && r.state) ? {} : r.stats;
    const [, extra, times] = /^(.+) (\S+)$/.exec(r.extra ?? '') ?? [];
    const lines = [
        ...(slot ? [{ label: slot[2]!, value: slot[3]! }] : []),
        ...statRows(stats, r.critCap),
        ...(extra ? [{ label: extra, value: times! }] : []),
    ];
    return {
        key: r.key,
        name: slot?.[1] ?? lineName(r),
        lines,
        state: r.state ?? (lines.length || r.pet ? '' : '—'),
        dim: isDimmed(props.group!.id, r),
        tip: kind.value === 'totem' ? props.totemTips?.[r.key] : undefined,
    };
}
/** The rows of the selected group, each with what it gives; the pet house slots come last, under a heading. */
const sections = computed(() => {
    const rows = props.group?.rows ?? [];
    return [
        { heading: '', rows: rows.filter(r => !r.pet).map(line) },
        { heading: '寵物小屋', rows: rows.filter(r => r.pet).map(line) },
    ].filter(s => s.rows.length);
});
/** Totems whose tooltip is open. */
const openTips = ref(new Set<string>());
function toggleTip(key: string) {
    if (!openTips.value.delete(key)) openTips.value.add(key);
}
/** What the folded list of the group needs; null for a group that is listed openly. */
const folded = computed(() => {
    const { group } = props;
    return group?.rows.length && FOLDED_LISTS.includes(group.id) ? { id: group.id, count: group.rows.length, sum: group.sum, critCap: group.critCap } : null;
});
</script>

<template>
  <div class="detail" data-detail>
    <div class="title" data-detail-title>{{ title }}</div>

    <template v-if="kind === 'p'">
      <div v-if="row?.note" class="line" data-note><span>{{ row.note.label }}</span><span class="num">{{ row.note.value }}</span></div>
      <ItemTip v-if="tip" :tip="tip" />
      <div v-else-if="row!.name === null" class="dim">{{ worn ? '無' : '—' }}</div>
      <template v-if="row?.awakening">
        <h4>覺醒能力</h4>
        <div v-for="(a, i) in row.awakening" :key="`awake:${i}`" class="item" data-awakening>
          <div class="line"><span>{{ a.name }}</span><span class="num">{{ a.value }}</span></div>
          <StatLines :lines="[{ label: '等級', value: `${a.level}` }]" />
        </div>
      </template>
      <div v-for="(t, i) in row?.inactive" :key="`off:${i}`" class="dim" data-condition>條件不符合，沒有生效{{ t && `：${t}` }}</div>
    </template>

    <template v-else-if="kind === 'ogham'">
      <div v-if="!runes" class="dim">—</div>
      <template v-else-if="rune">
        <StatLines :lines="[
          { label: '等級', value: `${rune.level}` },
          { label: '選項', value: `${rune.options.filter(o => o).length} 個` },
          ...statRows(row!.stats),
        ]" />
      </template>
      <div v-else class="dim">無</div>
    </template>

    <template v-else>
      <template v-if="kind === 'farm'">
        <div>{{ farmLine.value }}</div>
        <div v-if="farmLine.hint" class="dim">{{ farmLine.hint }}</div>
      </template>
      <component :is="folded ? FoldedList : 'div'" v-bind="folded">
        <template v-for="s in sections" :key="s.heading">
          <h4 v-if="s.heading">{{ s.heading }}</h4>
          <template v-for="r in s.rows" :key="r.key">
            <div class="item" :class="{ dim: r.dim }" data-source-row>
              <div class="line">
                <button v-if="r.tip" type="button" class="open" :aria-expanded="openTips.has(r.key)" @click="toggleTip(r.key)">
                  <i class="mdi" :class="openTips.has(r.key) ? 'mdi-chevron-down' : 'mdi-chevron-right'" />{{ r.name }}
                </button>
                <span v-else>{{ r.name }}</span>
                <span v-if="r.state" class="dim">{{ r.state }}</span>
              </div>
              <StatLines :lines="r.lines" />
            </div>
            <ItemTip v-if="r.tip && openTips.has(r.key)" :tip="r.tip" />
          </template>
        </template>
      </component>
      <div v-if="!sections.length && kind !== 'farm'" class="dim">{{ kind === 'totem' && totemsRead ? '無' : '—' }}</div>
      <template v-if="kind === 'skill' && skills?.length">
        <h4>目前秘法技能</h4>
        <div v-for="s in skills" :key="s.id" class="line" data-skill>
          <span>{{ s.name }}</span>
          <span>{{ skillRankLabel(s.rank) }}</span>
        </div>
      </template>
    </template>
  </div>
</template>

<style scoped>
.title { margin-bottom: var(--space-3); font-size: var(--fs-lg); font-weight: bold; overflow-wrap: anywhere; }
.line {
    display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--space-1) var(--space-3);
    padding: var(--space-1) 0; overflow-wrap: anywhere;
}
h4 { margin: var(--space-4) 0 var(--space-2); font-size: var(--fs-sm); font-weight: normal; color: var(--c-text-dim); }
.item { padding-bottom: var(--space-2); }
.num { font-family: var(--font-num); }
.dim { color: var(--c-text-dim); }
.open { display: inline-flex; align-items: center; gap: var(--space-2); padding: 0; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.open:focus-visible { outline: 1px solid var(--c-accent); outline-offset: 1px; }
.detail :deep(.item-tip) { max-width: none; margin-top: var(--space-3); }
</style>
