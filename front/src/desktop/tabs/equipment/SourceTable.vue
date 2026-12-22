<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { arcanaOf } from '@/vendor/gear/arcana/index.js';
import { tableColumns } from '@/vendor/gear/columns.js';
import { IN_BASE_LABEL, isDimmed, type GearGroup, type GearModel, type GearRow } from '@/lib/gearModel';
import { fmtStat, GEAR_COLUMNS } from '@/lib/gearStats';
import { loadSetting, saveSetting } from '@/lib/settingsStorage';
import DButton from '../../ui/DButton.vue';

const props = defineProps<{
    groups: GearGroup[];
    totals: GearModel['totals'];
    unclassified: GearModel['unclassified'];
    classId: number;
    /** Game data that is missing; '' when complete. */
    warning: string;
}>();
defineEmits<{ rowMenu: [e: MouseEvent, row: GearRow] }>();

const arcana = computed(() => arcanaOf(props.classId));
const allColumns = ref(loadSetting('equipmentOtherColumns', false, (v): v is boolean => typeof v === 'boolean'));
watch(allColumns, v => saveSetting('equipmentOtherColumns', v));
const columns = computed(() => tableColumns(arcana.value, [], allColumns.value)
    .map(({ key }) => GEAR_COLUMNS.find(c => c.key === key)!));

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
      <DButton v-if="arcana.others.length" size="sm" data-other-columns :aria-expanded="allColumns" @click="allColumns = !allColumns">
        {{ allColumns ? '只顯示主要欄位' : `顯示全部欄位（還有 ${arcana.others.length} 欄）` }}
      </DButton>
      <DButton size="sm" data-expand-all @click="toggleAll">{{ allOpen ? '全部收合' : '全部展開' }}</DButton>
    </div>
    <div v-if="warning" class="warn" data-gear-warning>{{ warning }}</div>
    <div class="scroll">
      <table data-table>
        <thead>
          <tr>
            <th><div class="source">來源</div></th>
            <th v-for="c in columns" :key="c.key">{{ c.label }}</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="g in groups" :key="g.id">
            <tr class="group" data-group-row>
              <th>
                <div class="source">
                <button type="button" class="toggle" :aria-expanded="open.has(g.id)" @click="toggle(g.id)">
                  <i class="mdi" :class="open.has(g.id) ? 'mdi-chevron-down' : 'mdi-chevron-right'" />{{ g.label }}
                </button>
                <span v-if="g.inBase" class="in-base">（{{ IN_BASE_LABEL }}）</span>
                <span v-if="g.note" class="in-base">（{{ g.note }}）</span>
                </div>
              </th>
              <td v-for="c in columns" :key="c.key">{{ fmtStat(c.key, g.sum[c.key]) }}</td>
            </tr>
            <template v-if="open.has(g.id)">
              <tr v-for="r in g.rows" :key="r.key" :class="{ dim: isDimmed(g.id, r) }" data-item-row @contextmenu="$emit('rowMenu', $event, r)">
                <th>
                  <div class="source child">
                    <!-- The label of a farm row is long and repeats what its name and state say. -->
                    <span v-if="g.id !== 'farm' || r.name === null" class="slot">{{ g.id === 'farm' ? '農場' : r.label }}</span>
                    <span v-if="r.name !== null" class="name">{{ r.name }}</span>
                    <span v-if="r.extra" class="extra">{{ r.extra }}</span>
                    <span v-if="r.state" class="extra">{{ r.state }}</span>
                    <span v-if="r.unmapped && !r.pet" class="extra">另有 {{ r.unmapped }} 項未計入</span>
                    <span v-if="r.inBase && !g.inBase" class="in-base">（{{ IN_BASE_LABEL }}）</span>
                  </div>
                </th>
                <td v-for="c in columns" :key="c.key">{{ fmtStat(c.key, r.stats[c.key]) }}</td>
              </tr>
            </template>
          </template>
          <!-- Not a source: it is in no total. -->
          <tr class="unsorted" data-unsorted-row>
            <th><div class="source">未歸類</div></th>
            <td v-for="c in columns" :key="c.key">{{ fmtStat(c.key, unclassified[c.key]) }}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <th><div class="source">素質資訊</div></th>
            <td v-for="c in columns" :key="c.key">{{ fmtStat(c.key, totals[c.key].value) }}</td>
          </tr>
        </tfoot>
      </table>
    </div>
    <div class="note">未歸類＝遊戲合計減去讀得到的來源，只供對照：0 是相符，— 是沒有資料可比。遊戲合計以目前拿著的武器為準。</div>
  </div>
</template>

<style scoped>
.head { display: flex; align-items: center; gap: var(--space-3); margin-bottom: var(--space-3); }
h3 { flex: 1; margin: 0; font-size: var(--fs-md); }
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
.unsorted th, .unsorted td, .dim th, .dim td { color: var(--c-text-dim); }
/* On its own line, so it does not widen the sticky first column. */
.in-base {
    display: block; max-width: 180px; padding-left: var(--space-4);
    white-space: normal; font-size: var(--fs-xs); color: var(--c-text-dim);
}
.extra { margin-left: var(--space-2); font-size: var(--fs-xs); color: var(--c-text-dim); }
.warn { margin-bottom: var(--space-3); font-size: var(--fs-sm); color: var(--c-warn); overflow-wrap: anywhere; }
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
/* A fixed width, so that opening rows does not widen the sticky first column. */
.source { width: 200px; white-space: normal; overflow-wrap: anywhere; }
.child { box-sizing: border-box; padding-left: var(--space-5); }
.slot { margin-right: var(--space-3); color: var(--c-text-dim); }
.note { margin-top: var(--space-2); font-size: var(--fs-sm); color: var(--c-text-dim); }
</style>
