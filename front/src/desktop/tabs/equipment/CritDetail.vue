<script setup lang="ts">
import { computed } from 'vue';
import type { Crit } from '@/vendor/gear/crit.js';

// What the critical rate comes to under its cap. What the cap is made of is not told here.
const props = defineProps<{ crit: Crit & { finalName: string } }>();

/** The rate leaves the ego weapon out, so it is told apart where the rate that counts does not just reach the cap. */
const showFinal = computed(() => {
    const { final, total, value } = props.crit;
    return final > 0 && !(total !== null && value === total);
});
const missing = computed(() => [...(props.crit.cap.value === null ? ['秘法等級獎勵'] : []), ...props.crit.cap.missing]);
</script>

<template>
  <div data-detail>
    <div class="title" data-detail-title>暴擊率</div>
    <div class="line"><span>目前算出的暴擊率</span><span>{{ crit.panel === null ? '—' : `${crit.panel}%` }}</span></div>
    <div class="line" data-crit-cap><span>暴擊率上限</span><span>{{ crit.total === null ? '未知' : `${crit.total}%` }}</span></div>
    <div v-if="showFinal" class="line" data-crit-final><span>{{ crit.finalName || '最終暴擊機率' }}</span><span>+{{ crit.final }}%</span></div>
    <div v-if="crit.value !== null" class="line sum" data-crit-value><span>實際暴擊率</span><span>{{ crit.value }}%</span></div>
    <div v-if="missing.length" class="warn" data-crit-missing>沒讀到{{ missing.join('、') }}，{{ crit.cap.value === null ? '無法計算上限' : '上限可能更高' }}</div>
  </div>
</template>

<style scoped>
.title { margin-bottom: var(--space-3); font-size: var(--fs-lg); font-weight: bold; }
.line { display: flex; justify-content: space-between; gap: var(--space-3); padding: var(--space-1) 0; }
.sum { border-top: 1px solid var(--c-line); }
.warn { margin-top: var(--space-3); font-size: var(--fs-sm); color: var(--c-warn); }
</style>
