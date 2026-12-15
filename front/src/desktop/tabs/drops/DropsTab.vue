<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import {
    distinctOptions, dungeonDisplayName, flattenBattles, toLocalRFC3339, type BattleRecord,
} from '@/lib/battleFilter';
import { aggregateDrops, type DropLine } from '@/lib/dropStats';
import { LicenseRequiredError } from '@/lib/configApi';
import { recordsItemFilter } from '@/lib/recordsItemFilter';
import { rewardItemName } from '@/lib/itemName';
import { useApiFetch } from '../../apiFetch';
import { useTabSwitch } from '../../session';
import DSelect, { type SelectItem } from '../../ui/DSelect.vue';
import DDateTimeField from '../../ui/DDateTimeField.vue';
import DIconButton from '../../ui/DIconButton.vue';
import DSpinner from '../../ui/DSpinner.vue';
import ItemIcon from '../../ui/ItemIcon.vue';

const apiFetch = useApiFetch();
const switchTab = useTabSwitch();

const battles = ref<BattleRecord[]>([]);
const loading = ref(true);
const error = ref<string | null>(null);

const dungeon = ref('');
const boss = ref('');
const source = ref('');
const sinceInput = ref('');

const SOURCE_ITEMS: SelectItem[] = [
    { value: 'party', title: '隊伍寶箱' },
    { value: 'chest', title: '個人寶箱' },
];
const rows = computed(() => flattenBattles(battles.value));
const dungeonItems = computed<SelectItem[]>(() => distinctOptions(battles.value, v => v.code)
    .map(code => ({ value: code, title: dungeonDisplayName(code) })));
const bossItems = computed<SelectItem[]>(() => distinctOptions(rows.value.filter(r => r.bossName), v => v.bossName ?? '')
    .map(v => ({ value: v, title: v })));

const stats = computed(() => aggregateDrops(rows.value, {
    dungeon: dungeon.value || undefined,
    boss: boss.value || undefined,
    source: (source.value || 'all') as 'party' | 'chest' | 'all',
    since: toLocalRFC3339(sinceInput.value || null),
}));
const maxOcc = computed(() => Math.max(1, ...stats.value.lines.map(l => l.occurrences)));

function pick(l: DropLine) {
    recordsItemFilter.value = { itemClass: l.itemClass, ...(l.enchant ? { enchant: l.enchant } : {}) };
    switchTab('records');
}

async function reload() {
    loading.value = true;
    error.value = null;
    try {
        const res = await apiFetch('/api/battles');
        if (!res.ok) {
            battles.value = [];
            error.value = '無法載入戰鬥紀錄，請稍後再試。';
            return;
        }
        battles.value = (await res.json()).battles ?? [];
    } catch (e) {
        if (e instanceof LicenseRequiredError) return;
        console.error('drops fetch failed', e);
        battles.value = [];
        error.value = '無法載入戰鬥紀錄，請稍後再試。';
    } finally {
        loading.value = false;
    }
}
onMounted(reload);
defineExpose({ reload });
</script>

<template>
  <div class="drops">
    <div class="toolbar">
      <DSelect v-model="dungeon" class="w-code" :items="dungeonItems" clearable placeholder="副本" aria-label="副本" />
      <DSelect v-model="boss" class="w-boss" :items="bossItems" clearable placeholder="BOSS 名稱" aria-label="BOSS 名稱" />
      <DSelect v-model="source" class="w-src" :items="SOURCE_ITEMS" clearable placeholder="來源：全部" aria-label="來源" />
      <DDateTimeField v-model="sinceInput" label="從" />
      <span class="grow" />
      <DIconButton icon="mdi-refresh" title="重新整理" :disabled="loading" data-refresh @click="reload" />
    </div>

    <div v-if="error" class="sheet" data-error>{{ error }}</div>
    <div v-else-if="loading && !battles.length" class="sheet"><DSpinner :size="16" /></div>
    <template v-else>
      <div class="tiles">
        <div class="tile" data-stat="runs"><div class="v">{{ stats.runs }}</div><div class="k">場次</div></div>
        <div class="tile" data-stat="party"><div class="v">{{ stats.runsWithParty }}</div><div class="k">有隊伍寶箱的場次</div></div>
        <div class="tile" data-stat="chests"><div class="v">{{ stats.chestsSeen }}</div><div class="k">看到的個人寶箱</div></div>
      </div>
      <div v-if="!stats.lines.length" class="sheet" data-empty>沒有獎勵紀錄。</div>
      <table v-else class="list">
        <thead>
          <tr>
            <th>物品</th><th>來源</th><th class="r">出現次數</th><th class="r">每場平均</th>
            <th class="dist">分布</th><th>你拿到</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="l in stats.lines" :key="`${l.source}-${l.itemClass}-${l.enchant ?? 0}`" data-drop-line
            @click="pick(l)"
          >
            <td><span class="it"><ItemIcon :item-class="l.itemClass" :enchant="l.enchant" /><span>{{ rewardItemName(l.itemClass, l.enchant) }}</span></span></td>
            <td>{{ l.source === 'party' ? '隊伍寶箱' : '個人寶箱' }}</td>
            <td class="r num">{{ l.occurrences }}</td>
            <td class="r">{{ l.perRun.toFixed(1) }}</td>
            <td><span class="bar" :style="{ width: `${Math.round(l.occurrences / maxOcc * 200)}px` }" /></td>
            <td class="dim">{{ l.mine }}</td>
          </tr>
        </tbody>
      </table>
      <p class="note">點一列物品，跳到紀錄分頁，只列出開到這件的場次。出現次數：隊伍寶箱算件數，個人寶箱算開到的人次（隊友的也算）。</p>
    </template>
  </div>
</template>

<style scoped>
.drops { padding: var(--space-3); }
.toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-3); margin-bottom: var(--space-3); }
.toolbar > .w-code { width: 170px; }
.toolbar > .w-boss { width: 160px; }
.toolbar > .w-src { width: 140px; }
.grow { flex: 1; }
.tiles { display: flex; gap: var(--space-3); margin-bottom: var(--space-3); }
.tile { border: 1px solid var(--c-line); background: var(--c-surface); border-radius: 4px; padding: 8px 14px; min-width: 150px; }
.tile .v { font-size: 22px; color: var(--c-number); font-family: Consolas, monospace; }
.tile .k { color: var(--c-text-dim); font-size: var(--fs-xs); }
.list { border-collapse: collapse; width: 100%; }
.list th { color: var(--c-text-dim); font-weight: normal; text-align: left; padding: 6px 12px; border-bottom: 1px solid var(--c-line); font-size: var(--fs-sm); }
.list td { padding: 7px 12px; border-bottom: 1px solid var(--c-line); }
.list tbody tr { cursor: pointer; }
.list tbody tr:hover { background: var(--c-surface-2); }
.dist { width: 240px; }
.r { text-align: right; }
.num { color: var(--c-number); font-family: Consolas, monospace; }
.dim { color: var(--c-text-dim); }
.it { display: inline-flex; gap: 8px; align-items: center; }
.bar { display: inline-block; height: 6px; background: var(--c-share, #4f9fd6); border-radius: 3px; vertical-align: middle; }
.note { color: var(--c-text-dim); font-size: var(--fs-xs); }
.sheet { padding: var(--space-5); color: var(--c-text-dim); }
</style>
