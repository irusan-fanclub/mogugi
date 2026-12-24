<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { ReadItem } from '@/lib/gearReads';

// The steps that get every record into the code, and which of them are done.
const props = defineProps<{ items: ReadItem[]; replay: boolean }>();

const ICON = { read: 'mdi-check', none: 'mdi-check', missing: 'mdi-circle-outline', failed: 'mdi-alert-outline' };

const steps = computed(() => {
    const step = (text: string, items: ReadItem[]) => ({ text, items, done: items.every(i => i.state !== 'missing') });
    return [
        step('先開 mogugi，再開遊戲登入。遊戲已經開著的話，關掉遊戲再登入，或先登入別的角色再換回來。', props.items.filter(i => i.id !== 'farm')),
        step('進一次自己的農場。', props.items.filter(i => i.id === 'farm')),
    ];
});
const done = computed(() => steps.value.every(s => s.done));
const summary = computed(() => {
    const read = props.items.filter(i => i.state === 'read' || i.state === 'none').length;
    const failed = props.items.filter(i => i.state === 'failed').length;
    if (read === props.items.length) return '全部讀到了';
    return `讀到 ${read}／${props.items.length} 項${failed ? `，${failed} 項這一版讀不到` : ''}`;
});

// A replay cannot be completed, so it does not ask for it.
const settled = computed(() => done.value || props.replay);
const open = ref(!settled.value);
watch(settled, v => { open.value = !v; });
</script>

<template>
  <section class="guide" data-read-guide>
    <button type="button" class="head" :aria-expanded="open" @click="open = !open">
      <i class="mdi" :class="open ? 'mdi-chevron-down' : 'mdi-chevron-right'" />
      <span class="title">裝備讀取流程</span>
      <span :class="items.every(i => i.state === 'read' || i.state === 'none') ? 'read' : 'missing'" data-read-summary>{{ summary }}</span>
    </button>
    <div v-if="open" class="body">
      <p v-if="replay" class="note" data-read-replay>正在重播錄製，沒讀到的項目無法補上。</p>
      <ol>
        <li v-for="(s, i) in steps" :key="i" :data-read-step="i + 1">
          <div v-if="!replay" :class="{ dim: s.done }">{{ s.text }}</div>
          <ul>
            <li v-for="it in s.items" :key="it.id" :data-read-item="it.id" :data-state="it.state">
              <i class="mdi" :class="[ICON[it.state], it.state]" />
              <span class="lab">{{ it.label }}</span>
              <span :class="it.state">{{ it.text }}</span>
            </li>
          </ul>
        </li>
        <li v-if="!replay" data-read-step="3">
          <div>按「複製」貼到魔古工坊，或按「在網頁開啟」。</div>
        </li>
      </ol>
      <p v-if="!replay" class="note" data-read-again>
        在遊戲改過替換勾選或魔法陣，要重做第 1 步；改過農場擺設，要再進一次農場；改過額外裝備欄的稱號，換頻就會更新。
      </p>
    </div>
  </section>
</template>

<style scoped>
.guide { margin-bottom: var(--space-4); border: 1px solid var(--c-line); border-radius: var(--radius); background: var(--c-surface); }
.head {
    display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-2) var(--space-3); width: 100%;
    padding: var(--space-3) var(--space-4); border: 0; background: transparent;
    color: var(--c-text); font: inherit; text-align: left; cursor: pointer;
}
.head:focus-visible { outline: 1px solid var(--c-accent); outline-offset: -1px; }
.title { font-weight: bold; }
.body { padding: 0 var(--space-4) var(--space-4); }
ol { margin: 0; padding-left: 1.5em; }
ol > li + li { margin-top: var(--space-3); }
ul { margin: var(--space-2) 0 0; padding: 0; list-style: none; }
ul > li { display: grid; grid-template-columns: 1.2em 6em minmax(0, 1fr); gap: var(--space-2); padding: var(--space-1) 0; }
.lab, .dim, .note { color: var(--c-text-dim); }
.read { color: var(--c-ok); }
.none { color: var(--c-text-dim); }
.missing, .failed { color: var(--c-warn); }
.note { margin: var(--space-3) 0 0; font-size: var(--fs-sm); }
.note:first-child { margin: 0 0 var(--space-3); }
</style>
