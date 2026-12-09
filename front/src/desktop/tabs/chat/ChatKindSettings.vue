<script setup lang="ts">
import { CHAT_GROUPS, CHAT_KINDS, isKindVisible, type KindVisibility } from '@/lib/chatKinds';
import { badgeWidth } from '@/lib/chatDisplay';
import DDialog from '../../ui/DDialog.vue';
import ChatKindBadge from './ChatKindBadge.vue';

const open = defineModel<boolean>({ default: false });
const props = defineProps<{ visibility: KindVisibility; kindCounts: Record<string, number> }>();
const emit = defineEmits<{ toggle: [id: string]; reset: [] }>();

const badgeW = badgeWidth(CHAT_KINDS.filter(k => !k.unsupported));
const vis = (id: string) => isKindVisible(id, props.visibility);
const SENDER: Record<string, string> = { server: '伺服器', self: '自己', player: '玩家', npc: 'NPC、怪物' };
const senders = (s?: string[]) => (s ?? []).map(x => SENDER[x]).join('、');
</script>

<template>
  <DDialog v-model="open" title="遊戲訊息：分類一覽" :width="760">
    <table class="tbl" data-kind-table :style="{ '--badge-w': badgeW }">
      <thead>
        <tr><th /><th>類別</th><th>標籤</th><th class="op">Opcode</th><th class="op">Type</th><th class="op">發送者</th><th class="num">當天數量</th></tr>
      </thead>
      <tbody v-for="g in CHAT_GROUPS" :key="g.id">
        <tr class="cat"><td colspan="7">{{ g.label }}</td></tr>
        <tr
          v-for="k in CHAT_KINDS.filter(x => x.group === g.id)" :key="k.id"
          :class="{ off: !vis(k.id), na: k.unsupported }" :data-row-kind="k.id"
        >
          <td>
            <i
              v-if="!k.unsupported" class="eye mdi" :class="vis(k.id) ? 'mdi-eye-outline' : 'mdi-eye-off-outline'"
              data-eye @click="emit('toggle', k.id)"
            />
          </td>
          <td class="lb">{{ k.label }}</td>
          <td class="tag"><ChatKindBadge v-if="!k.unsupported" :kind="k" /></td>
          <td class="op">
            <code v-if="k.opcode">{{ k.opcode }}</code><template v-else-if="!k.unsupported">其他</template>
            <template v-for="a in k.alt ?? []" :key="a.opcode"><br><code>{{ a.opcode }}</code></template>
          </td>
          <td class="op">
            <code v-if="k.type">{{ k.type }}</code>
            <template v-for="a in k.alt ?? []" :key="a.opcode"><br><code>{{ a.type }}</code></template>
          </td>
          <td class="op">{{ senders(k.senders) }}</td>
          <td class="num">{{ k.unsupported ? '未支援' : (kindCounts[k.id] ?? 0) }}</td>
        </tr>
      </tbody>
    </table>
    <p class="foot">
      <span class="reset" data-reset-all @click="emit('reset')">還原預設</span>
      眼睛跟第二列的眼睛是同一個設定，只影響顯示，不影響記錄。數量是目前選的那一天。
    </p>
  </DDialog>
</template>

<style scoped>
.tbl { width: 100%; border-collapse: collapse; font-size: var(--fs-md); }
th { text-align: left; color: var(--c-text-dim); font-weight: normal; font-size: var(--fs-sm); padding: 4px 6px; border-bottom: 1px solid var(--c-line); }
td { padding: 3px 6px; border-bottom: 1px solid var(--c-surface-2); vertical-align: top; }
.cat td { color: var(--c-text-dim); font-size: var(--fs-sm); padding-top: 10px; border-bottom-color: var(--c-line); }
tr.off .lb { color: var(--c-text-dim); text-decoration: line-through; }
tr.na td { color: var(--c-text-dim); opacity: 0.6; }
/* Packet details are for debugging; keep them narrow and faint. */
.op { color: var(--c-text-dim); font-size: 11px; opacity: 0.55; width: 1%; white-space: nowrap; }
.tag { width: 1%; white-space: nowrap; }
code { font-family: Consolas, monospace; font-size: 11px; }
.num { text-align: right; color: var(--c-text-dim); width: 70px; }
.eye { cursor: pointer; color: var(--c-text-dim); }
.eye:hover { color: var(--c-text); }
.foot { margin: var(--space-3) 0 0; font-size: var(--fs-sm); color: var(--c-text-dim); }
.reset { color: var(--c-share); cursor: pointer; margin-right: var(--space-3); }
</style>
