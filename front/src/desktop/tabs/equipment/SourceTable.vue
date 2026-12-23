<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { arcanaOf } from '@/vendor/gear/arcana/index.js';
import { tableColumns } from '@/vendor/gear/columns.js';
import type { CapColumn } from '@/vendor/gear/crit.js';
import type { SharpnessColumn } from '@/vendor/gear/sharpness.js';
import type { Stats } from '@/vendor/gear/total.js';
import { isDimmed, type GearGroup, type GearModel, type GearRow } from '@/lib/gearModel';
import { fmtStat, GEAR_COLUMNS, type GearStatKey } from '@/lib/gearStats';
import { loadSetting, saveSetting } from '@/lib/settingsStorage';
import DButton from '../../ui/DButton.vue';

const props = defineProps<{
    /** With the parts of the cap of the critical rate and of the piercing level. */
    groups: GearGroup[];
    cap: CapColumn;
    sharpness: SharpnessColumn;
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
const columns = computed(() => tableColumns(arcana.value, [props.cap, props.sharpness], allColumns.value)
    .map(({ key, label }) => ({ key, label: GEAR_COLUMNS.find(c => c.key === key)?.label ?? label })));
type ColumnKey = GearStatKey | 'critCap' | 'sharpness';
const partText = (v: number | null | undefined, unit = '') => v === undefined ? '—' : v === null ? '缺' : `${v}${unit}`;
const cell = (key: ColumnKey, of: { stats: Stats; critCap?: number | null; sharpness?: number | null }) =>
    key === 'critCap' ? partText(of.critCap, '%') : key === 'sharpness' ? partText(of.sharpness) : fmtStat(key, of.stats[key]);
/** The last row, where a dash is a number that is not known. */
const totalCell = (key: ColumnKey) =>
    key === 'critCap' || key === 'sharpness'
        ? cell(key, { stats: {}, critCap: props.cap.value ?? undefined, sharpness: props.sharpness.value ?? undefined })
        : fmtStat(key, props.totals[key].value);

const open = ref(new Set<string>());
const allOpen = computed(() => props.groups.every(g => open.value.has(g.id)));
function toggle(id: string) {
    if (!open.value.delete(id)) open.value.add(id);
}
function toggleAll() {
    // The rows of the base open one by one only.
    open.value = new Set(allOpen.value ? [] : [...open.value, ...props.groups.map(g => g.id)]);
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
                </div>
              </th>
              <td v-for="c in columns" :key="c.key">{{ cell(c.key, { stats: g.sum, critCap: g.critCap, sharpness: g.sharpness }) }}</td>
            </tr>
            <template v-if="open.has(g.id)">
              <template v-for="r in g.rows" :key="r.key">
              <tr :class="{ dim: isDimmed(g.id, r) }" data-item-row @contextmenu="$emit('rowMenu', $event, r)">
                <th>
                  <div class="source child">
                    <button v-if="r.children" type="button" class="toggle" data-children-toggle :aria-expanded="open.has(r.key)" @click="toggle(r.key)">
                      <i class="mdi" :class="open.has(r.key) ? 'mdi-chevron-down' : 'mdi-chevron-right'" />
                      <span v-if="r.label" class="slot">{{ r.label }}</span><span>{{ r.name }}</span>
                    </button>
                    <template v-else>
                    <!-- The label of a farm row is long and repeats what its name and state say. -->
                    <span v-if="g.id === 'farm' ? r.name === null : r.label" class="slot">{{ g.id === 'farm' ? '農場' : r.label }}</span>
                    <span v-if="r.name !== null" class="name">{{ r.name }}</span>
                    </template>
                    <span v-if="r.extra" class="extra">{{ r.extra }}</span>
                    <span v-if="r.state" class="extra">{{ r.state }}</span>
                    <div v-if="r.sub" class="extra under" data-row-sub>{{ r.sub }}</div>
                    <div v-for="(a, i) in r.awakening" :key="i" class="extra under" data-row-awakening>{{ a.name }} {{ a.value }}</div>
                    <span v-if="r.noFigure" class="extra">缺數值，沒有計入</span>
                  </div>
                </th>
                <td v-for="c in columns" :key="c.key">{{ cell(c.key, r) }}</td>
              </tr>
              <template v-if="r.children && open.has(r.key)">
                <tr v-for="(child, i) in r.children" :key="`${r.key}:${i}`" data-child-row>
                  <th>
                    <div class="source grandchild">
                      <span v-if="child.label" class="slot">{{ child.label }}</span>
                      <span v-if="child.name !== null" class="name">{{ child.name }}</span>
                    </div>
                  </th>
                  <td v-for="c in columns" :key="c.key">{{ cell(c.key, child) }}</td>
                </tr>
              </template>
              </template>
            </template>
          </template>
          <!-- Not a source: it is in no total. -->
          <tr class="unsorted" data-unsorted-row>
            <th><div class="source">未知差值</div></th>
            <td v-for="c in columns" :key="c.key">{{ c.key === 'critCap' || c.key === 'sharpness' ? '—' : fmtStat(c.key, unclassified[c.key]) }}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <th><div class="source">素質資訊</div></th>
            <td v-for="c in columns" :key="c.key">{{ totalCell(c.key) }}</td>
          </tr>
        </tfoot>
      </table>
    </div>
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
.extra { margin-left: var(--space-2); font-size: var(--fs-xs); color: var(--c-text-dim); }
.under { margin-left: 0; }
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
    text-align: left;
    cursor: pointer;
}
.toggle:focus-visible { outline: 1px solid var(--c-accent); outline-offset: 1px; }
/* A fixed width, so that opening rows does not widen the sticky first column. */
.source { width: 200px; white-space: normal; overflow-wrap: anywhere; }
.child { box-sizing: border-box; padding-left: var(--space-5); }
.grandchild { box-sizing: border-box; padding-left: calc(var(--space-5) * 2); }
.slot { margin-right: var(--space-3); color: var(--c-text-dim); }
</style>
