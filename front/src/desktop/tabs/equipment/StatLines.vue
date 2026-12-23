<script setup lang="ts">
// One line per value: the name on the left, the number on the right.
defineProps<{ lines: { label: string; value: string }[] }>();
</script>

<template>
  <div v-for="(l, i) in lines" :key="i" class="stat" data-stat-line>
    <span class="label">{{ l.label }}</span><span class="value">{{ l.value }}</span>
  </div>
</template>

<style scoped>
.stat { display: flex; justify-content: space-between; gap: var(--space-3); padding: 2px 0 2px var(--space-4); }
.label { min-width: 0; color: var(--c-text-dim); overflow-wrap: anywhere; }
.value { flex: none; max-width: 60%; font-family: var(--font-num); text-align: right; overflow-wrap: anywhere; }
</style>
