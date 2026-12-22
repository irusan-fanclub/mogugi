<script setup lang="ts">
import { ref, watch } from 'vue';
import type { BoardCell } from '@/lib/equipBoard';
import DTooltip from '../../ui/DTooltip.vue';
import ItemTip from '../../ui/ItemTip.vue';

// One worn-gear cell, selectable as a stat source; compact cells have no icon.
const props = defineProps<{
    cell: BoardCell; selected?: boolean; compact?: boolean;
    /** Gear was read, so an empty slot holds nothing. */
    read?: boolean;
}>();
defineEmits<{ select: [] }>();

// Most items have no icon upstream; drop a failed one instead of an empty frame.
const noIcon = ref(false);
watch(() => props.cell.entry?.item.id, () => { noIcon.value = false; });
</script>

<template>
  <div class="cell">
    <DTooltip bare class="fill">
      <button
        type="button"
        class="slot"
        :class="{ empty: cell.empty, tall: cell.tall, compact, on: selected }"
        data-slot
        :data-pocket="cell.pocket"
        :data-source="`p:${cell.pocket}`"
        :aria-pressed="!!selected"
        @click="$emit('select')"
      >
        <span class="lbl">{{ cell.label }}</span>
        <template v-if="cell.entry">
          <img
            v-if="!noIcon && !compact"
            class="ico"
            width="48"
            height="48"
            alt=""
            :src="`/icons/item/${cell.entry.item.id}.png`"
            @error="noIcon = true"
          >
          <span class="name" :title="cell.entry.name">{{ cell.entry.name }}</span>
          <span class="brief">{{ cell.entry.brief }}</span>
        </template>
        <span v-else class="none">{{ read ? '無' : '—' }}</span>
      </button>
      <template v-if="cell.entry?.tip" #content>
        <ItemTip :tip="cell.entry.tip" :title="cell.entry.name" />
      </template>
    </DTooltip>
  </div>
</template>

<style scoped>
.cell { min-width: 0; }
.fill { display: flex; height: 100%; }
.slot {
    display: flex;
    flex-direction: column;
    width: 100%;
    min-width: 0;
    min-height: 120px;
    padding: var(--space-3);
    border: 1px solid var(--c-line);
    border-radius: var(--radius);
    background: var(--c-surface);
    color: var(--c-text);
    font: inherit;
    text-align: center;
    cursor: pointer;
}
.slot.tall { min-height: 180px; }
.slot.compact { min-height: 72px; }
.slot.empty { color: var(--c-text-dim); }
.slot:hover { border-color: var(--c-text-dim); }
.slot:focus-visible { outline: 1px solid var(--c-accent); outline-offset: 1px; }
.slot.on { border-color: var(--c-accent); background: var(--c-surface-2); }
.lbl { align-self: flex-start; font-size: var(--fs-sm); color: var(--c-text-dim); }
.ico { display: block; margin: var(--space-2) auto; object-fit: contain; }
.name {
    margin-top: var(--space-2);
    font-size: var(--fs-md);
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow-wrap: anywhere;
}
.brief { font-size: var(--fs-xs); color: var(--c-text-dim); overflow-wrap: anywhere; }
.none { margin: auto 0; color: var(--c-text-dim); }
</style>
