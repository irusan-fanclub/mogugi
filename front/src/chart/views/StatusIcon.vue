<script setup lang="ts">
import { ref, watch } from 'vue';

const props = withDefaults(defineProps<{ src: string; name: string; title?: string; size?: number }>(), { size: 18 });
// A missing icon falls back to the first character of the name.
const failed = ref(false);
watch(() => props.src, () => { failed.value = false; });
</script>

<template>
    <img v-if="!failed" class="si" :src="src" :title="title ?? name" :width="size" :height="size" :alt="name" draggable="false" @error="failed = true">
    <span v-else class="si si-miss" :title="title ?? name" :style="{ width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.6)}px` }">{{ name.slice(0, 1) }}</span>
</template>

<style scoped>
.si { flex: none; border-radius: 2px; vertical-align: middle; }
.si-miss {
    display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box;
    border: 1px solid var(--c-line); color: var(--c-text-dim); line-height: 1;
}
</style>
