<script setup lang="ts">
import { computed } from 'vue';
import { displayName, displayText, kindTone, type ChatRow } from '@/lib/chatDisplay';
import ChatKindBadge from './ChatKindBadge.vue';

const props = defineProps<{ row: ChatRow; q?: string; flash?: boolean; hit?: boolean; date?: string }>();
const emit = defineEmits<{ name: [from: string] }>();

const pad = (n: number) => String(n).padStart(2, '0');
const time = computed(() => {
    const d = new Date(props.row.e.AtMs);
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
});
const name = computed(() => displayName(props.row));
const text = computed(() => displayText(props.row));
const isUnknown = computed(() => props.row.kind.id === 'other.unknown');
const badgeTitle = computed(() => (isUnknown.value ? `${props.row.e.Opcode} ${props.row.e.Type}` : props.row.kind.label));

const tone = computed(() => kindTone(props.row.kind));

// A drag that ends on the name selects text; don't treat it as a click.
const selecting = () => !!window.getSelection()?.toString();
function onName() {
    if (props.row.e.From && !selecting()) emit('name', props.row.e.From);
}

// Case-insensitive split so the matched part can be marked without v-html.
const parts = computed(() => {
    const q = props.q?.trim();
    if (!q) return [{ t: text.value, m: false }];
    const out: { t: string; m: boolean }[] = [];
    const lower = text.value.toLowerCase();
    const needle = q.toLowerCase();
    let i = 0;
    for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, i)) {
        if (at > i) out.push({ t: text.value.slice(i, at), m: false });
        out.push({ t: text.value.slice(at, at + needle.length), m: true });
        i = at + needle.length;
    }
    if (i < text.value.length) out.push({ t: text.value.slice(i), m: false });
    return out;
});
</script>

<template>
  <div
    class="r" :class="{ flash, hit }" :data-chat-row="hit ? undefined : ''" :data-hit="hit ? '' : undefined"
  >
    <span v-if="date" class="dt" data-hit-date>{{ date }}</span>
    <span class="t">{{ time }}</span>
    <ChatKindBadge :kind="row.kind" :title="badgeTitle" compact />
    <span
      class="n" :class="[`c-${tone}`, { none: !row.e.From }]" :title="name"
      @click.stop="onName"
    >{{ name }}</span>
    <span class="x" :title="text"><template v-for="(p, i) in parts" :key="i"><mark v-if="p.m">{{ p.t }}</mark><template v-else>{{ p.t }}</template></template></span>
  </div>
</template>

<style scoped>
.r { user-select: text; display: flex; gap: 10px; padding: 0 var(--space-4); align-items: center; height: 24px; font-size: var(--fs-md); white-space: nowrap; }
.r:hover { background: var(--c-surface); }
.r.hit { cursor: pointer; }
.r.flash { animation: flash 2s; }
@keyframes flash { from { background: #2a2614; } to { background: transparent; } }
.dt { color: var(--c-share); font-family: Consolas, monospace; font-size: var(--fs-sm); width: 44px; flex: none; }
.t { color: var(--c-text-dim); font-family: Consolas, monospace; font-size: var(--fs-sm); width: 62px; flex: none; }
.n { flex: none; width: 6em; overflow: hidden; text-overflow: ellipsis; cursor: pointer; }
.n.none { cursor: default; }
.n:not(.none):hover { text-decoration: underline; }
.x { overflow: hidden; text-overflow: ellipsis; min-width: 0; }
mark { background: color-mix(in srgb, var(--c-accent) 40%, transparent); color: inherit; }
.c-say { color: #d6d9df; }
.c-party { color: #7fd39a; }
.c-wh { color: #e0a3f0; }
.c-meg { color: #f0c060; }
.c-trade { color: #8cc4ef; }
.c-npc { color: #a9b3c4; }
</style>
