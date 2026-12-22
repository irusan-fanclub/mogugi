<script setup lang="ts">
import { computed } from 'vue';
import type { BoardCell } from '@/lib/equipBoard';
import { farmText, type FarmRecord } from '@/lib/characterInfo';
import { IN_BASE_LABEL, PACKET_LABEL, type SourceGroup, type SourceId } from '@/lib/gearSources';
import { fmtStat, GEAR_COLUMNS } from '@/lib/gearStats';
import DSegmented from '../../ui/DSegmented.vue';
import EquipSlot from './EquipSlot.vue';
import type { ArcanaSkill } from './SourceDetail.vue';

const props = defineProps<{
    cells: BoardCell[];
    groups: SourceGroup[];
    selected: SourceId;
    farm: FarmRecord | null;
    skills: ArcanaSkill[] | null;
    runes: { slot: number; level: number }[] | null;
    /** The snapshot and its totems were read, so an empty list means none. */
    read: boolean;
    /** A snapshot or equipment arrived, so an empty slot holds nothing. */
    worn: boolean;
}>();
const set = defineModel<0 | 1>('set', { required: true });
const emit = defineEmits<{ select: [id: SourceId]; slotMenu: [e: MouseEvent, cell: BoardCell] }>();
const SETS: { value: 0 | 1; label: string }[] = [{ value: 0, label: 'I' }, { value: 1, label: 'II' }];

const main = computed(() => props.cells.filter(c => c.area));
const rows = computed(() => {
    const pick = (pockets: number[]) => pockets.map(p => props.cells.find(c => c.pocket === p)!);
    return [
        { label: '遺物', cells: pick([32, 33, 34, 35]) },
        { label: '回音石', cells: pick([62, 63, 64]) },
        { label: '威光、星塵', cells: pick([51, 54]) },
    ];
});

const groupRows = (id: string) => props.groups.find(g => g.id === id)!.rows;
const runeSlots = computed(() => groupRows('ogham').map((r, i) => {
    const rune = props.runes?.find(x => x.slot === i + 1);
    return {
        id: r.id, label: r.slot,
        value: !props.runes ? '—' : (r.name ?? '無'),
        extra: rune ? `等級 ${rune.level}` : '',
    };
}));
const farm = computed(() => farmText(props.farm));
const totems = computed(() => groupRows('totem').map(r => ({
    id: r.id, name: r.name,
    effect: GEAR_COLUMNS.filter(c => r.stats[c.key]).map(c => `${c.label} ${fmtStat(r.stats[c.key], c.percent)}`).join('、'),
})));
const others = computed(() => {
    const count = props.skills && (props.skills.length ? `${props.skills.length} 招` : '無');
    const skill = count ? `${count}，${IN_BASE_LABEL}` : IN_BASE_LABEL;
    return [
        { id: 'skill', label: '技能加成', value: skill },
        { id: 'talent', label: '才能等級加成', value: '—' },
        { id: 'arcana', label: '秘法等級加成', value: IN_BASE_LABEL },
        { id: 'eweca', label: '艾維卡加成', value: groupRows('eweca')[0].read ? PACKET_LABEL : '—' },
    ];
});
</script>

<template>
  <div class="sources">
    <div class="head">
      <h4>裝備</h4>
      <DSegmented v-model="set" :options="SETS" data-set-switch aria-label="武器組" />
    </div>
    <div class="main">
      <EquipSlot
        v-for="c in main"
        :key="c.area"
        :cell="c"
        :read="worn"
        :selected="selected === `p:${c.pocket}`"
        :style="{ gridArea: c.area }"
        @select="emit('select', `p:${c.pocket}`)"
        @contextmenu="emit('slotMenu', $event, c)"
      />
    </div>

    <template v-for="row in rows" :key="row.label">
      <h4>{{ row.label }}</h4>
      <div class="grid">
        <EquipSlot
          v-for="c in row.cells"
          :key="c.pocket"
          compact
          :cell="c"
          :read="worn"
          :selected="selected === `p:${c.pocket}`"
          @select="emit('select', `p:${c.pocket}`)"
          @contextmenu="emit('slotMenu', $event, c)"
        />
      </div>
    </template>

    <h4>歐甘符文</h4>
    <div class="grid">
      <button
        v-for="r in runeSlots"
        :key="r.id"
        type="button"
        class="src"
        :data-source="r.id"
        :aria-pressed="selected === r.id"
        @click="emit('select', r.id)"
      >
        <span class="dim">{{ r.label }}</span>
        <span>{{ r.value }}</span>
        <span v-if="r.extra" class="dim">{{ r.extra }}</span>
      </button>
    </div>

    <h4>農場物品</h4>
    <button type="button" class="src line" data-source="farm" :aria-pressed="selected === 'farm'" @click="emit('select', 'farm')">
      <span :class="farm.state">{{ farm.value }}</span>
      <span v-if="farm.hint" class="dim">{{ farm.hint }}</span>
    </button>

    <div data-totems>
      <h4>圖騰<template v-if="read">（{{ totems.length }}）</template></h4>
      <div v-if="!totems.length" class="dim">{{ read ? '無' : '—' }}</div>
      <button
        v-for="t in totems"
        :key="t.id"
        type="button"
        class="src line"
        :data-source="t.id"
        :aria-pressed="selected === t.id"
        @click="emit('select', t.id)"
      >
        <span>{{ t.name }}</span>
        <span class="dim">{{ t.effect }}</span>
      </button>
    </div>

    <h4>其他加成</h4>
    <button
      v-for="o in others"
      :key="o.id"
      type="button"
      class="src line"
      :data-source="o.id"
      :aria-pressed="selected === o.id"
      @click="emit('select', o.id)"
    >
      <span>{{ o.label }}</span>
      <span class="dim">{{ o.value }}</span>
    </button>
  </div>
</template>

<style scoped>
h4 { margin: var(--space-4) 0 var(--space-2); font-size: var(--fs-sm); font-weight: normal; color: var(--c-text-dim); }
.head { display: flex; align-items: center; justify-content: space-between; margin-bottom: var(--space-2); }
.head h4 { margin: 0; }
.main {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    grid-template-areas: "accl head accr" "wl body wr" "hand foot robe";
    gap: 6px;
}
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 6px; }
.src {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
    padding: var(--space-3);
    border: 1px solid var(--c-line);
    border-radius: var(--radius);
    background: var(--c-surface);
    color: var(--c-text);
    font: inherit;
    font-size: var(--fs-md);
    overflow-wrap: anywhere;
    cursor: pointer;
}
.src.line {
    flex-direction: row; flex-wrap: wrap; justify-content: space-between;
    width: 100%; margin-bottom: var(--space-2); text-align: left;
}
.src:hover { border-color: var(--c-text-dim); }
.src:focus-visible { outline: 1px solid var(--c-accent); outline-offset: 1px; }
.src[aria-pressed="true"] { border-color: var(--c-accent); background: var(--c-surface-2); }
.dim { font-size: var(--fs-sm); color: var(--c-text-dim); }
.ok { color: var(--c-ok); }
.short { color: var(--c-accent); }
</style>
