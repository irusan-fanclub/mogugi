<script setup lang="ts">
import { computed } from 'vue';
import type { ownerProfile } from '@/protocols';
import type { BoardCell } from '@/lib/equipBoard';
import { farmText, type FarmRecord } from '@/lib/characterInfo';
import type { CircleInfo } from '@/lib/magicCircles';
import { IN_BASE_LABEL, OTHER_SOURCES, type GearGroup } from '@/lib/gearModel';
import { statLines } from '@/lib/gearStats';
import type { GroupId } from '@/vendor/gear/total.js';
import DSegmented from '../../ui/DSegmented.vue';
import EquipSlot from './EquipSlot.vue';
import FoldedList from './FoldedList.vue';

const props = defineProps<{
    cells: BoardCell[];
    groups: GearGroup[];
    selected: string;
    farm: FarmRecord | null;
    circles: CircleInfo | null;
    runes: ownerProfile['ogham'];
    /** The snapshot and its totems were read, so an empty list means none. */
    read: boolean;
    /** A snapshot or equipment arrived, so an empty slot holds nothing. */
    worn: boolean;
    /** The game data is still loading, so a rune's name is not known yet. */
    loading: boolean;
}>();
const set = defineModel<0 | 1>('set', { required: true });
const emit = defineEmits<{ select: [id: string]; slotMenu: [e: MouseEvent, cell: BoardCell] }>();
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

const group = (id: GroupId) => props.groups.find(g => g.id === id)!;
const runeSlots = computed(() => group('ogham').rows.map(r => {
    const rune = props.runes?.find(x => x.slot === r.slot);
    return {
        id: r.key, label: `歐甘符文 ${r.slot}`,
        value: !props.runes ? '—' : rune ? (r.name ?? (props.loading ? '—' : `#${rune.kind}`)) : '無',
        extra: rune ? `等級 ${rune.level}` : '',
    };
}));
const circleText = computed(() => {
    if (!props.circles) return '沒有資料';
    if (props.loading) return '—';
    const [first] = props.circles.sets;
    if (!first) return '無';
    return first.chosen ? `第 ${first.no} 組，${first.cells.length} 個效果` : props.circles.unchosen;
});
const farm = computed(() => farmText(props.farm));
const totems = computed(() => group('totem').rows.map(r => (
    { id: r.key, name: r.name ?? r.label, effect: statLines(r.stats).join('、') })));
// At most three stats of the group.
function summary({ inBase, sum }: GearGroup): string {
    if (inBase) return IN_BASE_LABEL;
    const lines = statLines(sum);
    return lines.slice(0, 3).join('、') + (lines.length > 3 ? '…' : '') || '—';
}
// The event and blessing groups exist only while the character has one.
const others = computed(() => OTHER_SOURCES.flatMap(id => {
    const g = props.groups.find(x => x.id === id);
    return g ? [{ id, label: g.label, value: summary(g) }] : [];
}));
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
      <FoldedList v-else id="totem" :count="totems.length" :sum="group('totem').sum">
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
      </FoldedList>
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
    <button type="button" class="src line" data-source="circles" :aria-pressed="selected === 'circles'" @click="emit('select', 'circles')">
      <span>魔法陣</span>
      <span class="dim">{{ circleText }}</span>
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
