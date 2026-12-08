<script setup lang="ts">
import { computed, ref } from 'vue';
import ItemIcon from '../../ui/ItemIcon.vue';
import { itemNameMap } from '@/store';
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
// Collapsed row: every personal chest's items summed by class; cheques have no icon.
const personalSum = computed(() => {
    const sum = new Map<number, number>();
    for (const c of chests.value) {
        for (const it of c.Items ?? []) {
            if (it.ItemClass !== CHECK) sum.set(it.ItemClass, (sum.get(it.ItemClass) ?? 0) + it.Count);
        }
    }
    return [...sum].map(([cls, count]) => ({ cls, count }));
});
const itemName = (cls: number) => itemNameMap.value[cls] ?? `Item ${cls}`;
const winnerText = (w: string) => w || (party.value?.Done ? '沒人拿' : '分配中');
</script>

<template>
  <div v-if="visible" class="rewards">
    <div class="head" :aria-expanded="open" @click="open = !open">
      <i class="mdi chev" :class="open ? 'mdi-chevron-down' : 'mdi-chevron-right'" />
      <i class="mdi mdi-treasure-chest chest" title="本場獎勵" />
      <span v-if="party" class="ics" data-party-icons>
        <ItemIcon v-for="(it, i) in party.Items" :key="i" :item-class="it.ItemClass" :count="it.Count" />
      </span>
      <span v-else class="dim">隊伍寶箱：等待中…</span>
      <template v-if="personalSum.length">
        <span class="sep" />
        <span class="ics" data-personal-icons title="個人寶箱合計">
          <ItemIcon v-for="it in personalSum" :key="it.cls" :item-class="it.cls" :count="it.count" />
        </span>
      </template>
    </div>
    <div v-if="open" class="det">
      <h5>隊伍寶箱</h5>
      <template v-if="party">
        <div v-for="(it, i) in party.Items" :key="i" class="row" data-party-item>
          <ItemIcon :item-class="it.ItemClass" :count="it.Count" />
          <span class="nm">{{ itemName(it.ItemClass) }}<template v-if="it.Count > 1"> ×{{ it.Count }}</template></span>
          <span :class="it.Winner ? 'win' : 'dim'">{{ winnerText(it.Winner) }}</span>
        </div>
      </template>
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
.chev { flex: none; margin-right: calc(-1 * var(--space-2)); color: var(--c-text-dim); }
.chest { flex: none; font-size: 18px; color: var(--c-accent); }
.sep { width: 1px; height: 16px; background: var(--c-line); }
.dim { color: var(--c-text-dim); font-size: 12px; }
.det { padding: 2px var(--space-3) var(--space-3) calc(var(--space-3) + 22px); font-size: 12px; }
h5 { margin: 6px 0 2px; font-size: 12px; color: var(--c-text-dim); font-weight: normal; }
.row { display: flex; align-items: center; gap: 10px; padding: 3px 0; }
.nm { width: 12em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.win { color: var(--c-text); }
.who { width: 140px; }
.ics { display: flex; align-items: center; gap: 9px; }
.chk { color: var(--c-accent); }
</style>
