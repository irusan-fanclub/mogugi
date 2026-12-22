<script setup lang="ts">
import { computed } from 'vue';
import { bigStats, fmtStat, GEAR_COLUMNS, type GearStatKey } from '@/lib/gearStats';
import { useContextMenu } from '../../ui/useContextMenu';

const props = defineProps<{
    stats: Record<GearStatKey, number | null>;
    classId: number;
    /** The character was read without the cap increases, so nothing is capped. */
    capsUnknown: boolean;
}>();
const emit = defineEmits<{ copy: [text: string] }>();
const ctx = useContextMenu();

interface Entry { key: string; label: string; value: string }
const ATTACK: GearStatKey[] = [
    'attackMax', 'attackMin', 'magicAttack', 'alchemyFire', 'alchemyWater', 'alchemyWind', 'alchemyEarth',
];
const GROUPS: GearStatKey[][] = [
    ['critDamage', 'extraDamage', 'balance', 'armorPierce'],
    ['str', 'int', 'dex', 'will', 'luck'],
    ['life', 'mana', 'stamina', 'defense', 'protection', 'magicDefense', 'magicProtection'],
];

const entry = (key: GearStatKey): Entry => {
    const c = GEAR_COLUMNS.find(col => col.key === key)!;
    return { key, label: c.label, value: fmtStat(props.stats[key], c.percent) };
};

const big = computed(() => bigStats(props.classId).map(entry));
// Attack stats of other arcana stay small; the four alchemy ones share a line.
const small = computed(() => {
    const large = bigStats(props.classId);
    const rest = ATTACK.filter(k => !large.includes(k));
    const out = rest.filter(k => !k.startsWith('alchemy')).map(entry);
    const alchemy = rest.filter(k => k.startsWith('alchemy')).map(entry);
    if (alchemy.length) {
        out.push({ key: 'alchemy', label: '鍊金術傷害（火／水／風／土）', value: alchemy.map(e => e.value).join('／') });
    }
    return out;
});
const groups = computed(() => [small.value, ...GROUPS.map(keys => keys.map(entry))]);

function menu(e: MouseEvent, s: Entry) {
    ctx.open(e, [{ label: '複製數值', action: () => emit('copy', `${s.label} ${s.value}`) }]);
}
</script>

<template>
  <div>
    <div class="big" data-big>
      <div v-for="s in big" :key="s.key" class="cell" :data-stat="s.key" @contextmenu="menu($event, s)">
        <span class="lab">{{ s.label }}</span>
        <span class="val" data-value>{{ s.value }}</span>
      </div>
    </div>
    <dl v-for="(g, i) in groups" :key="i" class="group">
      <div v-for="s in g" :key="s.key" class="row" :data-stat="s.key" @contextmenu="menu($event, s)">
        <dt class="lab">{{ s.label }}</dt>
        <dd data-value>{{ s.value }}</dd>
      </div>
    </dl>
    <div class="note" data-stat-note>
      由基礎素質與讀得到的來源相加，部分來源未計入，遊戲改版後可能失真{{ capsUnknown ? '；上限未知' : '' }}
    </div>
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
.lab { color: var(--c-text-dim); }
.note { margin-top: var(--space-3); font-size: var(--fs-sm); color: var(--c-text-dim); }
</style>
