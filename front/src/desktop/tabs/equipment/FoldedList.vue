<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { statLines, type GearStatKey } from '@/lib/gearStats';
import { loadSetting, saveSetting } from '@/lib/settingsStorage';

// The single items of a source behind a button, with the sum always in sight. The choice is remembered per source.
const props = defineProps<{ id: string; count: number; sum: Partial<Record<GearStatKey, number>>; critCap?: number | null }>();

const KEY = 'equipmentOpenLists';
const stored = () => loadSetting<string[]>(KEY, [], (v): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string'));
const open = ref(false);
watch(() => props.id, id => { open.value = stored().includes(id); }, { immediate: true });
function toggle() {
    open.value = !open.value;
    // Read again: another list may have been switched since.
    saveSetting(KEY, [...stored().filter(id => id !== props.id), ...(open.value ? [props.id] : [])]);
}
const sumText = computed(() => statLines(props.sum, props.critCap).join('、') || '—');
</script>

<template>
  <div>
    <div class="sum" data-list-sum><span>合計</span><span>{{ sumText }}</span></div>
    <button type="button" class="toggle" :data-list-fold="id" :aria-expanded="open" @click="toggle">
      <i class="mdi" :class="open ? 'mdi-chevron-down' : 'mdi-chevron-right'" />各項（{{ count }}）
    </button>
    <slot v-if="open" />
  </div>
</template>

<style scoped>
.sum { display: flex; justify-content: space-between; gap: var(--space-3); padding: var(--space-1) 0; overflow-wrap: anywhere; }
.sum > :first-child { flex: none; }
.sum > :last-child { text-align: right; }
.toggle {
    display: flex; align-items: center; gap: var(--space-2); width: 100%;
    padding: var(--space-2) 0; border: 0; background: transparent;
    color: var(--c-text); font: inherit; text-align: left; cursor: pointer;
}
.toggle:focus-visible { outline: 1px solid var(--c-accent); outline-offset: 1px; }
</style>
