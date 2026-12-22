<script setup lang="ts">
import { computed } from 'vue';
import type { Crit } from '@/vendor/gear/crit.js';

// What the cap of the critical rate is made of. Opened from the small text beside the rate.
const props = defineProps<{ crit: Crit }>();

const missing = computed(() => [...(props.crit.cap.value === null ? ['秘法等級獎勵'] : []), ...props.crit.cap.missing]);
</script>

<template>
  <div data-detail>
    <div class="title" data-detail-title>暴擊率</div>
    <div class="line"><span>目前算出</span><span>{{ crit.panel === null ? '—' : `${crit.panel}%` }}</span></div>
    <h4>上限的組成</h4>
    <div v-for="p in crit.cap.parts" :key="p.label" class="line" data-crit-part>
      <span>{{ p.label }}</span><span>{{ p.value ? `${p.value}%` : '—' }}</span>
    </div>
    <div class="line sum" data-crit-cap><span>上限</span><span>{{ crit.cap.value === null ? '未知' : `${crit.cap.value}%` }}</span></div>
    <div v-if="crit.final" class="line" data-crit-final><span>精靈武器（超過上限另外加）</span><span>{{ crit.final }}%</span></div>
    <div v-if="crit.value !== null" class="line sum" data-crit-value><span>實際採用{{ crit.final ? '（推定）' : '' }}</span><span>{{ crit.value }}%</span></div>
    <div v-if="missing.length" class="warn" data-crit-missing>沒讀到{{ missing.join('、') }}，{{ crit.cap.value === null ? '無法計算上限' : '上限可能更高' }}</div>
    <div class="note">暴擊率超過上限的部分不算。<template v-if="crit.final">先取上限再加精靈武器的順序是推定的。</template></div>
  </div>
</template>

<style scoped>
.title { margin-bottom: var(--space-3); font-size: var(--fs-lg); font-weight: bold; }
h4 { margin: var(--space-4) 0 var(--space-2); font-size: var(--fs-sm); font-weight: normal; color: var(--c-text-dim); }
.line { display: flex; justify-content: space-between; gap: var(--space-3); padding: var(--space-1) 0; }
.sum { border-top: 1px solid var(--c-line); }
.warn { margin-top: var(--space-3); font-size: var(--fs-sm); color: var(--c-warn); }
.note { margin-top: var(--space-4); font-size: var(--fs-sm); color: var(--c-text-dim); }
</style>
