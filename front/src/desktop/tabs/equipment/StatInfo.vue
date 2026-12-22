<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { arcanaOf } from '@/vendor/gear/arcana/index.js';
import { statGroups } from '@/vendor/gear/columns.js';
import { fmtStat, GEAR_COLUMNS, type GearStatKey } from '@/lib/gearStats';
import { loadSetting, saveSetting } from '@/lib/settingsStorage';
import type { GearModel } from '@/lib/gearModel';
import { useContextMenu } from '../../ui/useContextMenu';

const props = defineProps<{
    totals: GearModel['totals'];
    classId: number;
    /** The game data is still being read. */
    loading: boolean;
    version: string | null;
    /** Game data that is missing; '' when complete. */
    warning: string;
    /** Sources that were not read. */
    unread: string[];
    /** Effect conditions that cannot be told and are counted as met. */
    assumed: number;
}>();
const emit = defineEmits<{ copy: [text: string] }>();
const ctx = useContextMenu();

interface Entry { key: string; label: string; value: string; partial?: string }
const entry = (key: GearStatKey): Entry => {
    const c = GEAR_COLUMNS.find(col => col.key === key)!;
    return { key, label: c.label, value: fmtStat(key, props.totals[key].value), partial: props.totals[key].partial };
};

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
const sections = computed(() => statGroups(arcanaOf(props.classId)));
const big = computed(() => sections.value.find(g => g.id === 'headline')!.keys.map(entry));
const groups = computed(() => sections.value.filter(g => g.id !== 'headline' && g.id !== 'others').map(g => lines(g.keys)));
const others = computed(() => sections.value.find(g => g.id === 'others')!.keys);
const othersOpen = ref(loadSetting('equipmentOtherStats', false, (v): v is boolean => typeof v === 'boolean'));
watch(othersOpen, v => saveSetting('equipmentOtherStats', v));
/** A value may be over a cap that was not read, so it is not capped. */
const capsUnknown = computed(() => Object.values(props.totals).some(t => t.capUnknown));

function menu(e: MouseEvent, s: Entry) {
    ctx.open(e, [{ label: '複製數值', action: () => emit('copy', `${s.label} ${s.value}`) }]);
}
</script>

<template>
  <div>
    <div v-if="warning" class="warn" data-gear-warning>{{ warning }}</div>
    <div v-if="loading" class="note">讀取遊戲資料中</div>
    <div v-else-if="unread.length" class="warn" data-gear-unread>未讀到：{{ unread.join('、') }}，素質會少算</div>
    <div class="big" data-big>
      <div v-for="s in big" :key="s.key" class="cell" :data-stat="s.key" @contextmenu="menu($event, s)">
        <span class="lab">{{ s.label }}</span>
        <span class="val" data-value>{{ s.value }}</span>
        <span v-if="s.partial" class="partial">{{ s.partial }}</span>
      </div>
    </div>
    <dl v-for="(g, i) in groups" :key="i" class="group">
      <div v-for="s in g" :key="s.key" class="row" :data-stat="s.key" @contextmenu="menu($event, s)">
        <dt class="lab">{{ s.label }}</dt>
        <dd><span v-if="s.partial" class="partial">{{ s.partial }}</span> <span data-value>{{ s.value }}</span></dd>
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
      由基礎素質與讀得到的來源相加，遊戲改版後可能失真。<template v-if="version">遊戲資料 v{{ version }}。</template>
      <template v-if="capsUnknown">上限未知。</template>
    </div>
    <div v-if="assumed" class="note" data-assumed>有 {{ assumed }} 項效果條件無法判斷，當作成立</div>
  </div>
</template>

<style scoped>
.big { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-3); }
.cell {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3);
    border: 1px solid var(--c-line);
    border-radius: var(--radius);
    background: var(--c-bg-deep);
    text-align: center;
}
.cell .val { font-family: var(--font-num); font-size: 22px; color: var(--c-number); }
.group { margin: var(--space-3) 0 0; border-top: 1px solid var(--c-line); padding-top: var(--space-2); }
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
.partial { font-size: var(--fs-xs); color: var(--c-text-dim); }
.warn { margin-bottom: var(--space-3); font-size: var(--fs-sm); color: var(--c-warn); overflow-wrap: anywhere; }
</style>
