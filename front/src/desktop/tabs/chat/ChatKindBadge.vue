<script setup lang="ts">
import { computed } from 'vue';
import { badgeLabel, kindTone } from '@/lib/chatDisplay';
import type { ChatKind } from '@/lib/chatKinds';

const props = defineProps<{ kind: ChatKind; title?: string; compact?: boolean }>();
const tone = computed(() => kindTone(props.kind));
</script>

<template>
  <span class="b" :class="[`k-${tone}`, { compact }]" data-badge :title="title">{{ badgeLabel(kind) }}</span>
</template>

<style scoped>
/* Fixed width so the settings table lines up; message rows use .compact instead. */
.b {
    display: inline-block; width: 7.4em; flex: none; padding: 0 4px; border-radius: 3px;
    font-size: 11px; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.b.compact { width: auto; min-width: 4em; max-width: 6em; }
.k-say { background: #2b2f37; color: #d6d9df; }
.k-party { background: #1f3a2a; color: #7fd39a; }
.k-wh { background: #3a2440; color: #e0a3f0; }
.k-meg { background: #3d3218; color: #f0c060; }
.k-trade { background: #1d2f40; color: #8cc4ef; }
.k-sys { background: #2a2a2a; color: #9aa0aa; }
.k-ann { background: #3a1f1f; color: #f08a80; }
.k-npc { background: #262a33; color: #a9b3c4; }
.k-bat { background: #22262d; color: var(--c-text-dim); }
</style>
