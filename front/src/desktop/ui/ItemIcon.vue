<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { itemNameMap } from '@/store';

const props = defineProps<{ itemClass: number; count?: number }>();
const failed = ref(false);
watch(() => props.itemClass, () => { failed.value = false; });
const name = computed(() => itemNameMap.value[props.itemClass] ?? `Item ${props.itemClass}`);
const initial = computed(() => [...name.value][0] ?? '?');
</script>

<template>
  <span class="item-icon" :title="name">
    <img v-if="!failed" :src="`/icons/item/${itemClass}.png`" alt="" @error="failed = true" />
    <template v-else>{{ initial }}</template>
    <i v-if="count && count > 1" class="count">{{ count }}</i>
  </span>
</template>

<style scoped>
.item-icon {
  position: relative; display: inline-flex; align-items: center; justify-content: center;
  width: 20px; height: 20px; border-radius: 4px; flex: none; cursor: default;
  background: var(--c-surface-2); border: 1px solid var(--c-line); color: var(--c-text-dim);
  font-size: 11px; font-weight: 600;
}
img { width: 100%; height: 100%; object-fit: contain; }
.count {
  position: absolute; right: -5px; bottom: -5px; padding: 1px 3px; border-radius: 3px;
  background: rgb(0 0 0 / 0.8); color: var(--c-number); font-size: 10px; font-style: normal; line-height: 1;
}
</style>
