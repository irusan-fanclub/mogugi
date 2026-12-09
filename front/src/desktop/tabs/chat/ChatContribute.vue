<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { getDrops, putDrops } from '@/lib/dropsApi';
import { openExternal } from '@/lib/openExternal';
import DIconButton from '../../ui/DIconButton.vue';
import DSwitch from '../../ui/DSwitch.vue';
import DTooltip from '../../ui/DTooltip.vue';

const DROPS_PAGE = 'https://mabinogi.elden-mogu.com/drops/';
const HELP = '開啟後，mogugi 會把收到的全服上廣（副本掉寶、轉蛋、製作、開箱）送到魔古工坊的出貨紀錄。'
    + '不送聊天、密語、隊伍、公會訊息，也不送玩家廣播。網頁上名字只顯示第一個字。';

const enabled = ref<boolean | null>(null);
const busy = ref(false);

async function toggle(on: boolean) {
    if (enabled.value === null || busy.value) return;
    const prev = enabled.value;
    enabled.value = on;
    busy.value = true;
    try {
        enabled.value = (await putDrops(on)).enabled;
    } catch {
        enabled.value = prev;
    } finally {
        busy.value = false;
    }
}

onMounted(async () => {
    try { enabled.value = (await getDrops()).enabled; } catch { /* leave the switch disabled */ }
});
</script>

<template>
  <div class="contrib" data-contribute>
    <DSwitch
      :model-value="enabled ?? false" :disabled="enabled === null || busy" label="貢獻資料"
      data-contribute-switch @update:model-value="toggle"
    />
    <DTooltip :text="HELP" placement="top"><i class="mdi mdi-information-outline help" data-contribute-help /></DTooltip>
    <DIconButton icon="mdi-open-in-new" title="開啟出貨紀錄網頁" data-contribute-link @click="openExternal(DROPS_PAGE)" />
  </div>
</template>

<style scoped>
.contrib { flex: none; display: flex; align-items: center; gap: 4px; padding: 6px 8px 6px 12px; border-top: 1px solid var(--c-line); }
.help { color: var(--c-text-dim); font-size: 14px; cursor: help; }
</style>
