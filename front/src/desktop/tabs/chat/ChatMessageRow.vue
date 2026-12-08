<script setup lang="ts">
import { computed } from 'vue';
import { displayName, displayText, type ChatRow } from '@/lib/chatDisplay';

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
const badgeTitle = computed(() => (isUnknown.value ? `${props.row.e.Opcode} ${props.row.e.Type}` : undefined));

const TONE: Record<string, string> = {
    'chat.normal': 'say', 'chat.whisper': 'wh', 'chat.party': 'party', 'chat.npc': 'npc', 'sys.trade': 'trade',
};
const GROUP_TONE: Record<string, string> = {
    chat: 'say', broadcast: 'meg', announce: 'ann', system: 'sys', combat: 'bat', other: 'sys',
};
const tone = computed(() => TONE[props.row.kind.id] ?? GROUP_TONE[props.row.kind.group]);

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
    <span class="b" :class="`k-${tone}`" data-badge :title="badgeTitle">{{ isUnknown ? '未知' : row.kind.label }}</span>
    <span
      class="n" :class="[`c-${tone}`, { none: !row.e.From }]" :title="name"
      @click.stop="row.e.From && emit('name', row.e.From)"
    >{{ name }}</span>
    <span class="x" :title="text"><template v-for="(p, i) in parts" :key="i"><mark v-if="p.m">{{ p.t }}</mark><template v-else>{{ p.t }}</template></template></span>
  </div>
</template>

<style scoped>
.r { display: flex; gap: 10px; padding: 0 var(--space-4); align-items: center; height: 24px; font-size: var(--fs-md); white-space: nowrap; }
.r:hover { background: var(--c-surface); }
.r.hit { cursor: pointer; }
.r.flash { animation: flash 2s; }
@keyframes flash { from { background: #2a2614; } to { background: transparent; } }
.dt { color: var(--c-share); font-family: Consolas, monospace; font-size: var(--fs-sm); width: 44px; flex: none; }
.t { color: var(--c-text-dim); font-family: Consolas, monospace; font-size: var(--fs-sm); width: 62px; flex: none; }
.b { font-size: 11px; padding: 0 6px; border-radius: 3px; flex: none; min-width: 34px; text-align: center; }
.n { flex: none; width: 6em; overflow: hidden; text-overflow: ellipsis; cursor: pointer; }
.n.none { cursor: default; }
.n:not(.none):hover { text-decoration: underline; }
.x { overflow: hidden; text-overflow: ellipsis; min-width: 0; }
mark { background: color-mix(in srgb, var(--c-accent) 40%, transparent); color: inherit; }
.k-say { background: #2b2f37; color: #d6d9df; }
.k-party { background: #1f3a2a; color: #7fd39a; }
.k-wh { background: #3a2440; color: #e0a3f0; }
.k-meg { background: #3d3218; color: #f0c060; }
.k-trade { background: #1d2f40; color: #8cc4ef; }
.k-sys { background: #2a2a2a; color: #9aa0aa; }
.k-ann { background: #3a1f1f; color: #f08a80; }
.k-npc { background: #262a33; color: #a9b3c4; }
.k-bat { background: #22262d; color: var(--c-text-dim); }
.c-say { color: #d6d9df; }
.c-party { color: #7fd39a; }
.c-wh { color: #e0a3f0; }
.c-meg { color: #f0c060; }
.c-trade { color: #8cc4ef; }
.c-npc { color: #a9b3c4; }
</style>
