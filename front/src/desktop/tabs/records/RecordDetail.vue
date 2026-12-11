<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { BattleRow } from '@/lib/battleFilter';
import { arcanaIconUrl, arcanaTitle } from '@/lib/arcana';
import { humanReadableNumber } from '@/lib/util';
import { partyShare, sortedPlayers } from '@/lib/battleRecordsView';
import ItemIcon from '../../ui/ItemIcon.vue';
import DButton from '../../ui/DButton.vue';
import DTextarea from '../../ui/DTextarea.vue';

// Expanded row: party table and the per-file note.
const props = defineProps<{ row: BattleRow; draft?: string }>();
const emit = defineEmits<{ 'update:draft': [value: string]; save: [note: string] }>();

const players = computed(() => sortedPlayers(props.row));
const CHECK = 2004;
const party = computed(() => props.row.rewards?.PartyChest);
const chests = computed(() => props.row.rewards?.Chests ?? []);
const chestOf = (id: string) => chests.value.find(c => c.Owner === id);
// Members are entity ids; fall back to everyone when the party list is missing.
const roster = computed(() => {
    const all = props.row.players ?? [];
    const members = party.value?.Members ?? [];
    const inParty = all.filter(p => members.includes(p.EntityId));
    return inParty.length ? inParty : all;
});
const total = computed(() => props.row.partySize || roster.value.length);
// Rewards-only runs carry no party: list each chest under its opener.
const byChest = computed(() => !roster.value.length);
const saved = computed(() => props.row.note ?? '');
const text = ref(props.draft ?? saved.value);
watch(() => props.draft, v => { if (v !== undefined && v !== text.value) text.value = v; });
watch(text, v => emit('update:draft', v));
const dirty = computed(() => text.value !== saved.value);
</script>

<template>
  <div class="detail">
    <table v-if="row.players?.length" class="party">
      <thead>
        <tr><th>隊友</th><th>秘法</th><th class="r">傷害</th><th class="r">DPS</th><th class="r">活躍 DPS</th><th class="r">佔比</th></tr>
      </thead>
      <tbody>
        <tr v-for="pl in players" :key="pl.EntityId">
          <td>{{ pl.Name }}</td>
          <td>
            <img v-if="pl.Arcana" width="18" height="18" :src="arcanaIconUrl(pl.Arcana)" :title="arcanaTitle(pl.Arcana)">
            <template v-else>-</template>
          </td>
          <td class="r">{{ humanReadableNumber(pl.Damage) }}</td>
          <td class="r">{{ humanReadableNumber(pl.Dps) }}</td>
          <td class="r">{{ pl.ActiveDps ? humanReadableNumber(pl.ActiveDps) : '-' }}</td>
          <td class="r">{{ partyShare(row, pl) }}</td>
        </tr>
      </tbody>
    </table>
    <span v-else-if="!row.rewards" class="dim">此紀錄沒有隊伍資料</span>
    <template v-if="row.rewards">
      <div class="blk">
        <h4>隊伍寶箱</h4>
        <div v-if="party?.Items.length" class="items">
          <span v-for="(it, i) in party.Items" :key="i" class="it">
            <ItemIcon :item-class="it.ItemClass" :count="it.ItemClass === CHECK ? undefined : it.Count" />
            <span v-if="it.Winner" class="winner">{{ it.Winner }}</span>
          </span>
        </div>
        <div v-else class="dim pad">沒有隊伍寶箱</div>
      </div>
      <div class="blk">
        <template v-if="byChest">
          <h4>個人寶箱 · {{ chests.length }} 個</h4>
          <div v-for="(c, ci) in chests" :key="ci" class="line" data-chest-line>
            <span class="who">{{ c.OwnerName || c.Owner }}</span>
            <span class="items">
              <template v-for="(it, i) in c.Items" :key="i">
                <span v-if="it.ItemClass === CHECK" class="chk">支票</span>
                <ItemIcon v-else :item-class="it.ItemClass" :count="it.Count" />
              </template>
            </span>
          </div>
        </template>
        <h4 v-else>個人寶箱 · {{ chests.length }} / {{ total }} 人開了</h4>
        <div v-for="p in roster" :key="p.EntityId" class="line">
          <span class="who">{{ p.Name }}</span>
          <span v-if="chestOf(p.EntityId)" class="items">
            <template v-for="(it, i) in chestOf(p.EntityId)!.Items" :key="i">
              <span v-if="it.ItemClass === CHECK" class="chk">支票</span>
              <ItemIcon v-else :item-class="it.ItemClass" :count="it.Count" />
            </template>
          </span>
          <span v-else class="dim">沒看到開箱</span>
        </div>
      </div>
    </template>
    <div v-else class="blk dim pad">沒有獎勵紀錄</div>
    <div class="note">
      <DTextarea v-model="text" :rows="2" placeholder="筆記" aria-label="筆記" />
      <DButton size="sm" data-save-note :disabled="!dirty" @click="emit('save', text)">儲存筆記</DButton>
    </div>
  </div>
</template>

<style scoped>
.detail { display: flex; flex-wrap: wrap; gap: var(--space-5); padding: var(--space-3) var(--space-2); }
.party { border-collapse: collapse; font-size: var(--fs-sm); }
.party th, .party td { padding: var(--space-1) var(--space-4); text-align: left; }
.party th { color: var(--c-text-dim); font-weight: normal; }
.party .r { text-align: right; }
.party img { vertical-align: middle; }
.dim { color: var(--c-text-dim); }
.blk { border: 1px solid var(--c-line); border-radius: 4px; background: var(--c-surface); min-width: 0; align-self: flex-start; }
.blk h4 { margin: 0; padding: 6px 12px; font-size: 13px; font-weight: 600; border-bottom: 1px solid var(--c-line); }
.pad { padding: 6px 12px; font-size: var(--fs-sm); }
.line { display: flex; align-items: center; gap: 12px; padding: 5px 12px; font-size: var(--fs-sm); }
.who { width: 96px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.items { display: flex; align-items: center; gap: 9px; padding: 5px 12px; }
.line .items { padding: 0; }
.it { display: inline-flex; align-items: center; gap: 4px; }
.winner { font-size: 12px; color: var(--c-text-dim); }
.chk { color: var(--c-accent); font-size: var(--fs-sm); }
.note { display: flex; flex-direction: column; gap: var(--space-2); min-width: 260px; flex: 1; max-width: 420px; }
</style>
