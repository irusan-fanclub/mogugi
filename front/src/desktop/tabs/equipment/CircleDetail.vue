<script setup lang="ts">
import { READ_SETTINGS_AGAIN } from '@/lib/loginSettings';
import { splitEffect } from '@/lib/effectText';
import type { CircleInfo } from '@/lib/magicCircles';
import StatLines from './StatLines.vue';

// The magic circle sets. They raise skills, so they are in none of the totals.
defineProps<{ circles: CircleInfo | null; loading: boolean }>();

/** The effect with its number apart, or the whole sentence without a value. */
const head = (text: string) => splitEffect(text) ?? { label: text, value: '' };
</script>

<template>
  <div data-detail>
    <div class="title" data-detail-title>魔法陣</div>
    <div v-if="!circles" class="dim">沒有魔法陣資料。請開著 mogugi，{{ READ_SETTINGS_AGAIN }}</div>
    <div v-else-if="loading" class="dim">讀取遊戲資料中</div>
    <template v-else>
      <div v-if="!circles.sets.length" class="dim">無</div>
      <div v-if="circles.unchosen" class="dim" data-circle-unchosen>{{ circles.unchosen }}</div>
      <div v-for="s in circles.sets" :key="s.no" :class="{ dim: !s.chosen }" :data-circle-set="s.no">
        <h4>第 {{ s.no }} 組</h4>
        <div v-for="(c, i) in s.cells" :key="i" data-circle>
          <span v-if="c.text === null" class="warn">讀不到這個魔法陣{{ c.id ? `（#${c.id}）` : '' }}</span>
          <template v-else>
            <div class="line"><span>{{ head(c.text).label }}</span><span class="num">{{ head(c.text).value }}</span></div>
            <StatLines :lines="[{ label: '等級', value: `${c.level}` }]" />
          </template>
        </div>
      </div>
      <div class="dim note" data-circle-note>
        組合讀取時間 {{ circles.at }}。在遊戲改過的話，要{{ READ_SETTINGS_AGAIN }}
      </div>
    </template>
  </div>
</template>

<style scoped>
.title { margin-bottom: var(--space-3); font-size: var(--fs-lg); font-weight: bold; }
h4 { margin: var(--space-4) 0 var(--space-2); font-size: var(--fs-sm); font-weight: normal; color: var(--c-text-dim); }
.line { display: flex; justify-content: space-between; gap: var(--space-3); padding: var(--space-1) 0; overflow-wrap: anywhere; }
.num { flex: none; font-family: var(--font-num); }
.dim { color: var(--c-text-dim); }
.warn { color: var(--c-warn); }
.note { margin-top: var(--space-4); font-size: var(--fs-sm); }
</style>
