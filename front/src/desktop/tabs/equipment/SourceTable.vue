<script setup lang="ts">
import { computed, ref } from 'vue';
import { IN_BASE_IDS, IN_BASE_LABEL, PACKET_LABEL, type SourceGroup, type SourceRow } from '@/lib/gearSources';
import { fmtStat, GEAR_COLUMNS, type GearStatKey } from '@/lib/gearStats';
import DButton from '../../ui/DButton.vue';

const props = defineProps<{
    groups: SourceGroup[];
    stats: Record<GearStatKey, number | null>;
    unsorted: Record<GearStatKey, number | null>;
}>();
defineEmits<{ rowMenu: [e: MouseEvent, row: SourceRow] }>();

const open = ref(new Set<string>());
const allOpen = computed(() => props.groups.every(g => open.value.has(g.id)));
function toggle(id: string) {
    if (!open.value.delete(id)) open.value.add(id);
}
function toggleAll() {
    open.value = new Set(allOpen.value ? [] : props.groups.map(g => g.id));
}
</script>

<template>
  <div>
    <div class="head">
      <h3 data-block-title>素質來源總表</h3>
      <DButton size="sm" data-expand-all @click="toggleAll">{{ allOpen ? '全部收合' : '全部展開' }}</DButton>
    </div>
    <div class="scroll">
      <table data-table>
        <thead>
          <tr>
            <th>來源</th>
            <th v-for="c in GEAR_COLUMNS" :key="c.key">{{ c.label }}</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="g in groups" :key="g.id">
            <tr class="group" data-group-row>
              <th>
                <button type="button" class="toggle" :aria-expanded="open.has(g.id)" @click="toggle(g.id)">
                  <i class="mdi" :class="open.has(g.id) ? 'mdi-chevron-down' : 'mdi-chevron-right'" />{{ g.label }}
                </button>
                <span v-if="IN_BASE_IDS.includes(g.id)" class="in-base">（{{ IN_BASE_LABEL }}）</span>
                <span v-else-if="g.id === 'eweca'" class="in-base">（{{ PACKET_LABEL }}）</span>
              </th>
              <td v-for="c in GEAR_COLUMNS" :key="c.key">{{ fmtStat(g.total[c.key], c.percent) }}</td>
            </tr>
            <template v-if="open.has(g.id)">
              <tr v-for="r in g.rows" :key="r.id" data-item-row @contextmenu="$emit('rowMenu', $event, r)">
                <th>
                  <span class="slot">{{ r.slot }}</span>
                  <span v-if="r.name !== null" class="name" :title="r.name">{{ r.name }}</span>
                </th>
                <td v-for="c in GEAR_COLUMNS" :key="c.key">{{ fmtStat(r.stats[c.key], c.percent) }}</td>
              </tr>
            </template>
          </template>
          <!-- Not a source: it is in no total. -->
          <tr class="unsorted" data-unsorted-row>
            <th>未歸類</th>
            <td v-for="c in GEAR_COLUMNS" :key="c.key">{{ fmtStat(unsorted[c.key], c.percent) }}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <th>素質資訊</th>
            <td v-for="c in GEAR_COLUMNS" :key="c.key">{{ fmtStat(stats[c.key], c.percent) }}</td>
          </tr>
        </tfoot>
      </table>
    </div>
    <div class="note">細工、遺物、才能等尚未計入。未歸類＝遊戲合計減去讀得到的來源，只供對照；遊戲合計以目前拿著的武器為準。</div>
  </div>
</template>

<style scoped>
.head { display: flex; align-items: center; justify-content: space-between; margin-bottom: var(--space-3); }
h3 { margin: 0; font-size: var(--fs-md); }
.scroll { max-height: 440px; overflow: auto; border: 1px solid var(--c-line); border-radius: var(--radius); }
table { border-collapse: separate; border-spacing: 0; width: 100%; }
th, td {
    padding: var(--space-2) var(--space-3);
    border-bottom: 1px solid var(--c-line);
    background: var(--c-surface);
    white-space: nowrap;
    font-weight: normal;
}
td { text-align: right; font-family: var(--font-num); }
th { text-align: left; }
th:first-child { position: sticky; left: 0; z-index: 1; border-right: 1px solid var(--c-line); }
thead th { position: sticky; top: 0; z-index: 2; color: var(--c-text-dim); }
tfoot th, tfoot td { position: sticky; bottom: 0; z-index: 2; background: var(--c-surface-2); border-top: 1px solid var(--c-line); }
thead th:first-child, tfoot th:first-child { z-index: 3; }
.group th, .group td { background: var(--c-surface-2); }
.unsorted th, .unsorted td { color: var(--c-text-dim); }
/* On its own line, so it does not widen the sticky first column. */
.in-base { display: block; padding-left: var(--space-4); font-size: var(--fs-xs); color: var(--c-text-dim); }
.toggle {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--c-text);
    font: inherit;
    cursor: pointer;
}
.toggle:focus-visible { outline: 1px solid var(--c-accent); outline-offset: 1px; }
.slot { margin-left: var(--space-5); color: var(--c-text-dim); }
.name {
    display: inline-block;
    max-width: 150px;
    margin-left: var(--space-3);
    overflow: hidden;
    text-overflow: ellipsis;
    vertical-align: bottom;
}
.note { margin-top: var(--space-2); font-size: var(--fs-sm); color: var(--c-text-dim); }
</style>
