<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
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
// Only offer an action for states the user can act on; check errors stay hidden.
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

// The notes popover closes on any click outside it, like the import menu.
const wrap = ref<HTMLElement>();
function onDown(e: Event) {
    if (open.value && !wrap.value?.contains(e.target as Node)) open.value = false;
}
onMounted(() => document.addEventListener('pointerdown', onDown));
onBeforeUnmount(() => document.removeEventListener('pointerdown', onDown));
</script>

<template>
  <div v-if="kind" ref="wrap" class="update" :class="`k-${kind}`" data-update data-nodrag>
    <span class="msg" data-update-msg :title="kind === 'error' ? s?.error : undefined">
      <template v-if="kind === 'available'">{{ title }}</template>
      <template v-else-if="kind === 'downloading'">
        <span class="track" aria-hidden="true"><span class="fill" :style="{ width: `${pct}%` }" /></span>下載中 {{ pct }}%
      </template>
      <template v-else-if="kind === 'applying'">正在重新啟動…</template>
      <template v-else>{{ s?.error }}</template>
    </span>
    <DButton v-if="notes && kind === 'available'" size="sm" data-update-notes-toggle @click="open = !open">
      {{ open ? '收合說明' : '更新內容' }}
    </DButton>
    <DButton v-if="kind === 'available'" size="sm" variant="primary" data-update-apply @click="open = false; apply()">更新並重新啟動</DButton>
    <DButton v-else-if="kind === 'error'" size="sm" variant="primary" data-update-apply @click="apply()">重試</DButton>
    <div v-if="open && notes && kind === 'available'" class="pop" role="dialog" aria-label="更新內容" data-update-notes>{{ notes }}</div>
  </div>
</template>

<style scoped>
.update { position: relative; display: flex; align-items: center; gap: var(--space-3); min-width: 0; font-size: var(--fs-sm); }
.msg { display: inline-flex; align-items: center; gap: var(--space-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 280px; }
.k-available .msg { color: var(--c-accent); }
.k-error .msg { color: var(--c-err); }
.track { display: inline-block; width: 64px; height: 4px; border-radius: 2px; background: var(--c-line); overflow: hidden; flex: none; }
.fill { display: block; height: 100%; background: var(--c-accent); transition: width .3s; }
.pop {
    position: absolute;
    top: calc(100% + var(--space-2));
    right: 0;
    z-index: 100;
    width: 320px;
    max-height: 240px;
    overflow-y: auto;
    padding: var(--space-4);
    border: 1px solid var(--c-line);
    border-radius: var(--radius);
    background: var(--c-surface-2);
    white-space: pre-wrap;
    color: var(--c-text);
}
</style>
