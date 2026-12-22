<script lang="ts">
export interface ArcanaSkill { id: string; name: string; rank: number }
</script>

<script setup lang="ts">
import { computed } from 'vue';
import type { ownerProfile } from '@/protocols';
import { farmText, type FarmRecord } from '@/lib/characterInfo';
import { IN_BASE_IDS, IN_BASE_LABEL, PACKET_LABEL, type SourceRow } from '@/lib/gearSources';
import { fmtStat, GEAR_COLUMNS } from '@/lib/gearStats';
import type { Tip } from '@/lib/itemTooltip';
import { skillRankLabel } from '@/lib/totemStats';
import ItemTip from '../../ui/ItemTip.vue';

// The full content of the selected source.
const props = defineProps<{
    row: SourceRow;
    /** Tooltip of the worn item or totem, when the source is one. */
    tip: Tip | null;
    farm: FarmRecord | null;
    skills: ArcanaSkill[] | null;
    runes: ownerProfile['ogham'];
    /** A snapshot or equipment arrived, so an empty slot holds nothing. */
    worn: boolean;
}>();

const kind = computed(() => props.row.id.split(':')[0]);
const rune = computed(() => props.runes?.find(r => props.row.id === `ogham:${r.slot}`));
const farmLine = computed(() => farmText(props.farm));
const statLines = computed(() => GEAR_COLUMNS.filter(c => props.row.stats[c.key]));
</script>

<template>
  <div class="detail" data-detail>
    <div class="title" data-detail-title>{{ row.name ?? row.slot }}</div>

    <template v-if="kind === 'p'">
      <ItemTip v-if="tip" :tip="tip" />
      <div v-else-if="row.name === null" class="dim">{{ worn ? '無' : '—' }}</div>
    </template>

    <template v-else-if="kind === 'ogham'">
      <div v-if="!runes" class="dim">—</div>
      <template v-else-if="rune">
        <div>等級 {{ rune.level }}</div>
        <div class="dim">{{ rune.options.filter(o => o).length }} 個選項</div>
      </template>
      <div v-else class="dim">無</div>
    </template>

    <template v-else-if="kind === 'farm'">
      <div>{{ farmLine.value }}</div>
      <div v-if="farmLine.hint" class="dim">{{ farmLine.hint }}</div>
      <template v-if="farm?.recorded">
        <div v-for="(f, i) in farm.items" :key="i" class="line">
          <span class="dim">設施 {{ f.facilityId }}</span>
          <span>{{ f.metadata }}</span>
        </div>
      </template>
    </template>

    <template v-else-if="kind === 'totem'">
      <div v-for="c in statLines" :key="c.key">{{ c.label }} {{ fmtStat(row.stats[c.key], c.percent) }}</div>
      <ItemTip v-if="tip" :tip="tip" />
    </template>

    <template v-else-if="IN_BASE_IDS.includes(row.id)">
      <div class="dim" data-detail-note>{{ IN_BASE_LABEL }}</div>
      <template v-if="kind === 'skill' && skills">
        <div v-if="!skills.length" class="dim">無</div>
        <div v-for="s in skills" :key="s.id" class="line" data-skill>
          <span>{{ s.name }}</span>
          <span>{{ skillRankLabel(s.rank) }}</span>
        </div>
      </template>
    </template>

    <template v-else-if="row.read">
      <div class="dim" data-detail-note>{{ PACKET_LABEL }}</div>
      <div v-for="c in statLines" :key="c.key">{{ c.label }} {{ fmtStat(row.stats[c.key], c.percent) }}</div>
    </template>

    <div v-else class="dim">—</div>
  </div>
</template>

<style scoped>
.title { margin-bottom: var(--space-3); font-size: var(--fs-lg); font-weight: bold; overflow-wrap: anywhere; }
.line { display: flex; justify-content: space-between; gap: var(--space-3); padding: var(--space-1) 0; overflow-wrap: anywhere; }
.dim { color: var(--c-text-dim); }
.detail :deep(.item-tip) { max-width: none; margin-top: var(--space-3); }
</style>
