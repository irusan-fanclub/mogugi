<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { getDrops, putDrops, type DropsStatus } from '@/lib/dropsApi';
import DSwitch from '../../ui/DSwitch.vue';
import DTooltip from '../../ui/DTooltip.vue';

const POLL_MS = 10_000;
const HELP = '開啟後，mogugi 會把收到的全服上廣（副本掉寶、轉蛋、製作、開箱）送到魔古工坊的出貨紀錄。'
    + '不送聊天、密語、隊伍、公會訊息，也不送玩家廣播。網頁上名字只顯示第一個字。';

const st = ref<DropsStatus | null>(null);
const busy = ref(false);
let timer: ReturnType<typeof setInterval> | undefined;

async function refresh() {
    try {
        const s = await getDrops();
        if (!busy.value) st.value = s;
    } catch { /* keep the last known state */ }
}

async function toggle(on: boolean) {
    if (!st.value || busy.value) return;
    const prev = st.value;
    st.value = { ...prev, enabled: on };
    busy.value = true;
    try {
        st.value = await putDrops(on);
    } catch {
        st.value = prev;
    } finally {
        busy.value = false;
    }
}

const pad = (n: number) => String(n).padStart(2, '0');
function stamp(ms: number) {
    const d = new Date(ms);
    return `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

onMounted(() => {
    void refresh();
    timer = setInterval(refresh, POLL_MS);
});
onBeforeUnmount(() => clearInterval(timer));
</script>

<template>
  <div class="contrib" data-contribute>
    <div class="row">
      <DSwitch
        :model-value="st?.enabled ?? false" :disabled="!st || busy" label="貢獻資料"
        data-contribute-switch @update:model-value="toggle"
      />
      <DTooltip :text="HELP" placement="top"><i class="mdi mdi-information-outline help" data-contribute-help /></DTooltip>
    </div>
    <div v-if="st?.enabled && st.lastCount > 0" class="last" data-contribute-last>
      已上傳 {{ st.lastCount }} 則（{{ stamp(st.lastAtMs) }}）
    </div>
  </div>
</template>

<style scoped>
.contrib { flex: none; padding: 6px 12px 8px; border-top: 1px solid var(--c-line); }
.row { display: flex; align-items: center; gap: 4px; }
.help { color: var(--c-text-dim); font-size: 14px; cursor: help; }
.last { font-size: 11px; color: var(--c-text-dim); margin-top: 2px; }
</style>
