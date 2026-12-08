<script setup lang="ts">
import { computed, ref } from 'vue';
import ItemIcon from '../../ui/ItemIcon.vue';
import { liveRewards, rewardsIn, type FightRewards } from '@/lib/rewardsStore';

const props = defineProps<{
    /** Every player character seen; party members are looked up here by entity id. */
    players: { id: string; name: string }[];
    /** Players who hit the boss; the roster when no party chest names the members. */
    fighters: string[];
    /** The boss's down time and the next boss's (unix seconds); rewards in between are this fight's. */
    from: number | null;
    to: number | null;
    /** The boss is down in the current run and its party chest has not arrived. */
    waiting: boolean;
}>();
const open = ref(false);
const CHECK = 2004;

const picked = computed((): FightRewards => props.from === null
    ? { party: null, chests: [] }
    : rewardsIn(liveRewards.value, props.from, props.to));
const party = computed(() => picked.value.party);
const chests = computed(() => picked.value.chests);
const visible = computed(() => party.value !== null || chests.value.length > 0 || props.waiting);
const chestOf = (id: string) => chests.value.find(c => c.Id === id);
// Members are entity ids; without them, the fighters and chest owners. Never every
// player seen, or bystanders show as "not opened".
const roster = computed(() => {
    const members = party.value?.Members ?? [];
    const inParty = props.players.filter(p => members.includes(p.id));
    if (inParty.length > 0) return inParty;
    return props.players.filter(p => props.fighters.includes(p.id) || chestOf(p.id));
});
const opened = computed(() => roster.value.filter(p => chestOf(p.id)).length);
const winners = computed(() => [...new Set((party.value?.Items ?? []).map(i => i.Winner).filter(Boolean))]);
</script>

<template>
  <div v-if="visible" class="rewards">
    <div class="head" @click="open = !open">
      <span class="t">本場獎勵</span>
      <span v-if="party" class="sec">
        <span class="lbl">隊伍寶箱</span>
        <ItemIcon v-for="(it, i) in party.Items" :key="i" :item-class="it.ItemClass" :count="it.Count" />
      </span>
      <span v-else class="lbl">隊伍寶箱：等待中…</span>
      <span class="caret">{{ open ? '⌃' : '⌄' }}</span>
    </div>
    <div v-if="open" class="det">
      <h5>隊伍寶箱{{ winners.length ? ` · 得主：${winners.join('、')}` : '' }}</h5>
      <div v-if="party" class="row"><span class="ics">
        <ItemIcon v-for="(it, i) in party.Items" :key="i" :item-class="it.ItemClass" :count="it.Count" />
      </span></div>
      <div v-else class="row dim">等待中…</div>
      <h5>個人寶箱 · {{ opened }} / {{ roster.length }} 人開了</h5>
      <div v-for="p in roster" :key="p.id" class="row">
        <span class="who">{{ p.name }}</span>
        <span v-if="chestOf(p.id)" class="ics">
          <template v-for="(it, i) in chestOf(p.id)!.Items" :key="i">
            <span v-if="it.ItemClass === CHECK" class="chk">支票</span>
            <ItemIcon v-else :item-class="it.ItemClass" :count="it.Count" />
          </template>
        </span>
        <span v-else class="dim">還沒開箱</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.rewards { background: var(--c-surface); }
.head { display: flex; align-items: center; gap: var(--space-3); padding: var(--space-2) var(--space-3); cursor: pointer; }
.t { width: 140px; color: var(--c-text-dim); font-size: 13px; }
.sec { display: inline-flex; align-items: center; gap: 8px; }
.lbl, .dim { color: var(--c-text-dim); font-size: 12px; }
.caret { margin-left: auto; color: var(--c-text-dim); }
.det { padding: 2px var(--space-3) var(--space-3); font-size: 12px; }
h5 { margin: 6px 0 2px; font-size: 12px; color: var(--c-text-dim); font-weight: normal; }
.row { display: flex; align-items: center; gap: 10px; padding: 3px 0; }
.who { width: 140px; }
.ics { display: flex; align-items: center; gap: 9px; }
.chk { color: var(--c-accent); }
</style>
