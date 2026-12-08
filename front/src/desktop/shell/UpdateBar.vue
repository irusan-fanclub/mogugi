<script setup lang="ts">
import { computed, ref } from 'vue';
import { useUpdateStatus } from '@/lib/updateStatus';
import DButton from '../ui/DButton.vue';

const { status, applyStarted, apply } = useUpdateStatus();
const open = ref(false);

const s = computed(() => status.value);
const version = computed(() => s.value?.available?.app?.version ?? '');
const notes = computed(() => s.value?.available?.app?.notes ?? '');
const pct = computed(() => {
    const p = s.value?.progress;
    return p && p.total > 0 ? Math.min(100, Math.floor(p.done * 100 / p.total)) : 0;
});
// Only offer an action for states the user can act on; check errors stay out of the bar.
const kind = computed(() => {
    const st = s.value?.state;
    if (st === 'available' || st === 'ready') return 'available';
    if (st === 'downloading' || st === 'applying') return st;
    if (st === 'error' && applyStarted.value) return 'error';
    return '';
});
const title = computed(() => version.value
    ? `mogugi 有新版 v${version.value}`
    : `遊戲資料有更新（${s.value?.available?.data?.source ?? ''}）`);
</script>

<template>
  <div v-if="kind" class="update-bar" :class="`k-${kind}`" data-update-bar>
    <div class="line">
      <span class="msg" data-update-msg>
        <template v-if="kind === 'available'">{{ title }}</template>
        <template v-else-if="kind === 'downloading'">下載中 {{ pct }}%</template>
        <template v-else-if="kind === 'applying'">正在重新啟動…</template>
        <template v-else>{{ s?.error }}</template>
      </span>
      <DButton v-if="notes && kind === 'available'" data-update-notes-toggle @click="open = !open">
        {{ open ? '收合說明' : '更新內容' }}
      </DButton>
      <DButton v-if="kind === 'available'" variant="primary" data-update-apply @click="apply()">更新並重新啟動</DButton>
      <DButton v-else-if="kind === 'error'" variant="primary" data-update-apply @click="apply()">重試</DButton>
    </div>
    <div v-if="open && notes && kind === 'available'" class="notes" data-update-notes>{{ notes }}</div>
  </div>
</template>

<style scoped>
.update-bar { flex: none; padding: var(--space-2) var(--space-4); border-bottom: 1px solid var(--c-line); background: var(--c-bg-deep); font-size: var(--fs-md); }
.k-error { color: var(--c-danger, #e5484d); }
.line { display: flex; align-items: center; gap: var(--space-3); }
.msg { flex: 1; min-width: 0; }
.notes { margin-top: var(--space-2); max-height: 160px; overflow-y: auto; white-space: pre-wrap; color: var(--c-text-dim); font-size: var(--fs-sm); }
</style>
