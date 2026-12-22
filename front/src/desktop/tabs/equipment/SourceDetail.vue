<script lang="ts">
export interface ArcanaSkill { id: string; name: string; rank: number }
</script>

<script setup lang="ts">
import { computed } from 'vue';
import type { ownerProfile } from '@/protocols';
import { farmText, skillRankLabel, type FarmRecord } from '@/lib/characterInfo';
import { slotLabel } from '@/lib/equipBoard';
import { IN_BASE_LABEL, type GearGroup, type GearRow } from '@/lib/gearModel';
import { statLines } from '@/lib/gearStats';
import type { Tip } from '@/lib/itemTooltip';
import ItemTip from '../../ui/ItemTip.vue';

// The full content of the selected source: a row (worn slot, rune, totem) or a whole group.
const props = defineProps<{
    row?: GearRow;
    group?: GearGroup;
    /** Tooltip of the worn item or totem, when the source is one. */
    tip: Tip | null;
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
const note = computed(() => props.group?.inBase ? IN_BASE_LABEL : props.group?.note);
/** The rows of the selected group, each with what it gives. */
const rows = computed(() => (props.group?.rows ?? []).map(r => ({
    key: r.key,
    name: kind.value === 'farm' ? (r.name ?? r.label) : [r.label, r.name].filter(Boolean).join('　'),
    effect: r.covered ? '有更高的，未生效' : statLines(r.stats).join('、') || '—',
    covered: r.covered,
    inBase: r.inBase && !props.group!.inBase,
    unmapped: r.unmapped,
})));
</script>

<template>
  <div class="detail" data-detail>
    <div class="title" data-detail-title>{{ title }}</div>

    <template v-if="kind === 'p'">
      <ItemTip v-if="tip" :tip="tip" />
      <div v-else-if="row!.name === null" class="dim">{{ worn ? '無' : '—' }}</div>
    </template>

    <template v-else-if="kind === 'ogham'">
      <div v-if="!runes" class="dim">—</div>
      <template v-else-if="rune">
        <div>等級 {{ rune.level }}</div>
        <div class="dim">{{ rune.options.filter(o => o).length }} 個選項</div>
        <div v-for="line in statLines(row!.stats)" :key="line">{{ line }}</div>
      </template>
      <div v-else class="dim">無</div>
    </template>

    <template v-else-if="kind === 'totem'">
      <div v-for="line in statLines(row!.stats)" :key="line">{{ line }}</div>
      <div v-if="row!.unmapped" class="dim">另有 {{ row!.unmapped }} 項未計入</div>
      <ItemTip v-if="tip" :tip="tip" />
    </template>

    <template v-else>
      <template v-if="kind === 'farm'">
        <div>{{ farmLine.value }}</div>
        <div v-if="farmLine.hint" class="dim">{{ farmLine.hint }}</div>
      </template>
      <div v-if="note" class="dim" data-detail-note>{{ note }}</div>
      <div v-for="r in rows" :key="r.key" class="line" :class="{ dim: r.covered }" data-source-row>
        <span>{{ r.name }}<span v-if="r.inBase" class="dim">（{{ IN_BASE_LABEL }}）</span></span>
        <span>{{ r.effect }}<span v-if="r.unmapped" class="dim">　另有 {{ r.unmapped }} 項未計入</span></span>
      </div>
      <div v-if="!rows.length && kind !== 'farm'" class="dim">—</div>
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
.dim { color: var(--c-text-dim); }
.detail :deep(.item-tip) { max-width: none; margin-top: var(--space-3); }
</style>
