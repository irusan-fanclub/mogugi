<script setup lang="ts">
import { computed } from 'vue';
import { CHAT_GROUPS, CHAT_KINDS, isKindVisible, type ChatGroup, type KindVisibility } from '@/lib/chatKinds';

const props = defineProps<{
    /** 'all' or a group id. */
    group: ChatGroup | 'all';
    /** The kind being isolated, or ''. */
    sub: string;
    visibility: KindVisibility;
    /** Rows of the loaded day per kind id (merged rows count once, under their kind). */
    kindCounts: Record<string, number>;
}>();
const emit = defineEmits<{
    'update:group': [v: ChatGroup | 'all'];
    'update:sub': [v: string];
    toggle: [id: string];
    reset: [];
}>();

const vis = (id: string) => isKindVisible(id, props.visibility);
const groupKinds = (g: ChatGroup) => CHAT_KINDS.filter(k => k.group === g);
const groupCount = (g: ChatGroup) => groupKinds(g).filter(k => vis(k.id))
    .reduce((n, k) => n + (props.kindCounts[k.id] ?? 0), 0);
const total = computed(() => CHAT_KINDS.filter(k => vis(k.id)).reduce((n, k) => n + (props.kindCounts[k.id] ?? 0), 0));
const allHidden = (g: ChatGroup) => !groupKinds(g).some(k => !k.unsupported && vis(k.id));

function pickGroup(g: ChatGroup | 'all') {
    emit('update:group', g);
    emit('update:sub', '');
}
const pickKind = (id: string) => emit('update:sub', props.sub === id ? '' : id);
</script>

<template>
  <div class="bar">
    <div class="groups">
      <span class="chip" :class="{ on: group === 'all' }" data-group="all" @click="pickGroup('all')">
        全部<b>{{ total }}</b>
      </span>
      <span
        v-for="g in CHAT_GROUPS" :key="g.id" class="chip"
        :class="{ on: group === g.id, hid: allHidden(g.id) }" :data-group="g.id" @click="pickGroup(g.id)"
      >
        {{ g.label }}<b>{{ allHidden(g.id) ? '隱藏中' : groupCount(g.id) }}</b>
      </span>
    </div>
    <div v-if="group !== 'all'" class="kinds">
      <template v-for="k in groupKinds(group)" :key="k.id">
        <span v-if="k.unsupported" class="chip off-na" title="還沒支援">{{ k.label }}<b>未支援</b></span>
        <span
          v-else class="chip sub" :class="{ on: sub === k.id, off: !vis(k.id) }" :data-kind="k.id"
          @click="pickKind(k.id)"
        >
          <span class="lb">{{ k.label }}</span><b>{{ kindCounts[k.id] ?? 0 }}</b>
          <i
            class="eye mdi" :class="vis(k.id) ? 'mdi-eye-outline' : 'mdi-eye-off-outline'" data-eye
            :title="vis(k.id) ? '點一下隱藏' : '點一下顯示'" @click.stop="emit('toggle', k.id)"
          />
        </span>
      </template>
      <span class="reset" data-reset @click="emit('reset')">還原預設</span>
    </div>
  </div>
</template>

<style scoped>
.bar { display: flex; flex-direction: column; gap: var(--space-2); padding: 0 var(--space-4) var(--space-3); }
.groups, .kinds { display: flex; gap: var(--space-2); flex-wrap: wrap; align-items: center; }
.chip {
    display: inline-flex; align-items: center; gap: 4px; font-size: var(--fs-sm); padding: 1px 10px;
    border: 1px solid var(--c-line); border-radius: 11px; color: var(--c-text-dim); cursor: pointer; user-select: none;
}
.chip.on { border-color: var(--c-accent); color: var(--c-text); }
.chip.hid { opacity: 0.5; }
.chip b { font-weight: normal; color: var(--c-text-dim); }
.chip.sub { padding-right: 0; background: var(--c-bg-deep); }
.chip.sub.off { opacity: 0.5; }
.chip.sub.off .lb { text-decoration: line-through; }
.chip.off-na { cursor: default; opacity: 0.5; background: var(--c-bg-deep); }
.eye { display: inline-flex; align-items: center; justify-content: center; width: 24px; align-self: stretch; border-left: 1px solid var(--c-line); }
.eye:hover { color: var(--c-text); }
.reset { margin-left: auto; font-size: var(--fs-sm); color: var(--c-share); cursor: pointer; }
</style>
