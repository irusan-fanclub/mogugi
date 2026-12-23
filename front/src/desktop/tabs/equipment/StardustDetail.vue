<script setup lang="ts">
import { computed } from 'vue';
import { splitEffect } from '@/lib/effectText';
import type { GearStardust } from '@/lib/gearCode';
import type { GearData } from '@/vendor/gear/data.js';
import { SWITCHED, gradeDamage, supportList } from '@/vendor/gear/stardust.js';
import StatLines from './StatLines.vue';

// The stardust of the character, which its item does not tell. Nothing of it changes a stat.
const props = defineProps<{ stardust: GearStardust; data: GearData }>();

const effects = computed(() => supportList(props.stardust, props.data).map(e => {
    const { enabled } = props.stardust;
    const off = !!enabled && SWITCHED.includes(e.id) && !enabled.includes(e.id);
    const parts = (e.text ?? '').split('、').filter(Boolean).map(text => ({ text, line: splitEffect(text) }));
    return { ...e, parts, off, state: enabled && SWITCHED.includes(e.id) ? `・${off ? '未啟用' : '啟用'}` : '' };
}));
</script>

<template>
  <div class="stardust" data-stardust>
    <div v-if="!stardust.grade" class="dim">沒有星塵的等級</div>
    <template v-else>
      <div class="line"><span>星塵等級</span><span>{{ stardust.grade }}</span></div>
      <div class="line"><span>支援效果傷害</span><span>×{{ gradeDamage(stardust.grade) }}</span></div>
      <div class="line"><span>形象的支援傷害加成</span><span>{{ stardust.supportDamage ? `+${stardust.supportDamage}%` : '沒有' }}</span></div>
      <div v-if="!stardust.enabled" class="line" data-stardust-unread><span>啟用（爆破、閃焰、籠罩）</span><span>未讀到</span></div>
      <h4>支援效果</h4>
      <div v-for="e in effects" :key="e.id" class="effect" :class="{ dim: e.off }" data-stardust-effect>
        <div class="line"><span>{{ e.name }}</span><span>Lv.{{ e.level }}{{ e.state }}</span></div>
        <template v-for="(p, i) in e.parts" :key="i">
          <StatLines v-if="p.line" :lines="[p.line]" />
          <div v-else class="text">{{ p.text }}</div>
        </template>
      </div>
    </template>
  </div>
</template>

<style scoped>
.stardust { margin-top: var(--space-3); }
.line { display: flex; justify-content: space-between; gap: var(--space-3); padding: var(--space-1) 0; }
h4 { margin: var(--space-4) 0 var(--space-2); font-size: var(--fs-sm); font-weight: normal; color: var(--c-text-dim); }
.dim, .text { color: var(--c-text-dim); }
.text { padding: 2px 0 2px var(--space-4); overflow-wrap: anywhere; }
.effect { padding-bottom: var(--space-2); }
</style>
