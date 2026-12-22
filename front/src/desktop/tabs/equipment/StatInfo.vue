<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { arcanaOf } from '@/vendor/gear/arcana/index.js';
import { statGroups, type StatGroupId } from '@/vendor/gear/columns.js';
import { fmtStat, GEAR_COLUMNS, type GearStatKey } from '@/lib/gearStats';
import { loadSetting, saveSetting } from '@/lib/settingsStorage';
import type { GearModel } from '@/lib/gearModel';
import { useContextMenu } from '../../ui/useContextMenu';

const props = defineProps<{
    totals: GearModel['totals'];
    classId: number;
    finalDamage: GearModel['finalDamage'];
    crit: GearModel['crit'];
    /** The detail shows the cap of the critical rate. */
    critSelected: boolean;
    /** The game data is still being read. */
    loading: boolean;
    version: string | null;
    /** Game data that is missing; '' when complete. */
    warning: string;
    /** Sources that were not read. */
    unread: string[];
}>();
const emit = defineEmits<{ copy: [text: string]; selectCrit: [] }>();
const ctx = useContextMenu();

interface Entry { key: string; label: string; value: string; partial?: string }
const entry = (key: GearStatKey): Entry => {
    const c = GEAR_COLUMNS.find(col => col.key === key)!;
    return { key, label: c.label, value: fmtStat(key, props.totals[key].value), partial: props.totals[key].partial };
};

/** Beside the critical rate; empty when neither is known. That the ego weapon goes over the cap is not confirmed. */
const critCap = computed(() => {
    if (!props.crit) return '';
    const { panel, cap, final } = props.crit;
    if (cap.value === null) return panel === null ? '' : '上限未知';
    return `上限${cap.missing.length ? '至少' : ''} ${cap.value}%${final ? `＋精靈武器 ${final}%` : ''}`;
});

/** The four alchemy stats share a line. */
function lines(keys: GearStatKey[]): Entry[] {
    const alchemy = keys.filter(k => k.startsWith('alchemy')).map(entry);
    const out = keys.filter(k => !k.startsWith('alchemy')).map(entry);
    if (alchemy.length) {
        out.push({
            key: 'alchemy', label: '鍊金術傷害（火／水／風／土）', value: alchemy.map(e => e.value).join('／'),
            partial: alchemy[0]!.partial,
        });
    }
    return out;
}
const keysOf = computed(() => Object.fromEntries(statGroups(arcanaOf(props.classId)).map(g => [g.id, g.keys])) as
    Record<StatGroupId, GearStatKey[]>);
const groups = computed(() => {
    const { headline, damage, attributes, pools, defence } = keysOf.value;
    return [[...headline.map(entry), ...lines(damage)], ...[attributes, pools, defence].map(lines)];
});
const others = computed(() => keysOf.value.others);
const othersOpen = ref(loadSetting('equipmentOtherStats', false, (v): v is boolean => typeof v === 'boolean'));
watch(othersOpen, v => saveSetting('equipmentOtherStats', v));
/** A value may be over a cap that was not read, so it is not capped. */
const capsUnknown = computed(() => Object.values(props.totals).some(t => t.capUnknown));

function menu(e: MouseEvent, s: Pick<Entry, 'label' | 'value'>) {
    ctx.open(e, [{ label: '複製數值', action: () => emit('copy', `${s.label} ${s.value}`) }]);
}
</script>

<template>
  <div>
    <div v-if="warning" class="warn" data-gear-warning>{{ warning }}</div>
    <div v-if="loading" class="note">讀取遊戲資料中</div>
    <div v-else-if="unread.length" class="warn" data-gear-unread>未讀到：{{ unread.join('、') }}，素質會少算</div>
    <dl v-for="(g, i) in groups" :key="i" class="group">
      <div v-for="s in g" :key="s.key" class="row" :data-stat="s.key" @contextmenu="menu($event, s)">
        <dt class="lab">{{ s.label }}</dt>
        <dd>
          <button
            v-if="s.key === 'critRate' && critCap"
            type="button"
            class="cap"
            data-crit
            :aria-pressed="critSelected"
            @click="emit('selectCrit')"
          >{{ critCap }}</button>
          <span v-if="s.partial" class="partial">{{ s.partial }}</span> <span data-value>{{ s.value }}</span>
        </dd>
      </div>
    </dl>
    <dl v-if="finalDamage.length" class="group" data-final-damage>
      <div v-for="s in finalDamage" :key="s.label" class="row" @contextmenu="menu($event, s)">
        <dt class="lab">{{ s.label }}</dt>
        <dd>{{ s.value }}</dd>
      </div>
    </dl>
    <template v-if="others.length">
      <button type="button" class="fold" data-other-stats :aria-expanded="othersOpen" @click="othersOpen = !othersOpen">
        <i class="mdi" :class="othersOpen ? 'mdi-chevron-down' : 'mdi-chevron-right'" />其他素質（{{ others.length }} 項）
      </button>
      <dl v-if="othersOpen" class="group">
        <div v-for="s in lines(others)" :key="s.key" class="row" :data-stat="s.key" @contextmenu="menu($event, s)">
          <dt class="lab">{{ s.label }}</dt>
          <dd><span v-if="s.partial" class="partial">{{ s.partial }}</span> <span data-value>{{ s.value }}</span></dd>
        </div>
      </dl>
    </template>
    <div class="note" data-stat-note>
      遊戲改版後可能失真<template v-if="version">（遊戲資料 v{{ version }}）</template><template v-if="capsUnknown">。素質上限未知</template>
    </div>
  </div>
</template>

<style scoped>
.group { margin: var(--space-3) 0 0; border-top: 1px solid var(--c-line); padding-top: var(--space-2); }
.group:first-of-type { margin-top: 0; border-top: 0; padding-top: 0; }
.row { display: flex; justify-content: space-between; gap: var(--space-3); padding: var(--space-1) var(--space-2); }
dd { margin: 0; font-family: var(--font-num); text-align: right; }
/* Beside the groups, so it lines up with their rows. */
.fold {
    display: flex; align-items: center; gap: var(--space-2); width: 100%;
    margin-top: var(--space-3); padding: var(--space-2) var(--space-2) 0;
    border: 0; border-top: 1px solid var(--c-line); background: transparent;
    color: var(--c-text); font: inherit; text-align: left; cursor: pointer;
}
.fold:focus-visible { outline: 1px solid var(--c-accent); outline-offset: 1px; }
.fold + .group { margin-top: 0; border-top: 0; }
.lab { color: var(--c-text-dim); }
.note { margin-top: var(--space-3); font-size: var(--fs-sm); color: var(--c-text-dim); }
.cap {
    margin-right: var(--space-2); padding: 0; border: 0; background: transparent;
    color: var(--c-text-dim); font-family: var(--font-ui); font-size: var(--fs-xs); text-decoration: underline dotted; cursor: pointer;
}
.cap:hover, .cap[aria-pressed="true"] { color: var(--c-accent); }
.cap:focus-visible { outline: 1px solid var(--c-accent); outline-offset: 1px; }
.partial { font-size: var(--fs-xs); color: var(--c-text-dim); }
.warn { margin-bottom: var(--space-3); font-size: var(--fs-sm); color: var(--c-warn); overflow-wrap: anywhere; }
</style>
