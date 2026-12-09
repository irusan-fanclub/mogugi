<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { type DropsState, type DropsStatus, getDrops, putDrops } from '@/lib/dropsApi';
import { openExternal } from '@/lib/openExternal';
import DIconButton from '../../ui/DIconButton.vue';
import DSwitch from '../../ui/DSwitch.vue';
import DTooltip from '../../ui/DTooltip.vue';

const DROPS_PAGE = 'https://mabinogi.elden-mogu.com/drops/';
const HELP = '開啟後，mogugi 會把收到的全服上廣（副本掉寶、轉蛋、製作、開箱）送到魔古工坊的出貨紀錄。'
    + '不送聊天、密語、隊伍、公會訊息，也不送玩家廣播。網頁上名字只顯示第一個字。';

const POLL_MS = 5000;
const STATE_TEXT: Record<Exclude<DropsState, 'off'>, string> = {
    on: '上傳中',
    replay: '重播中，不會上傳',
    noServer: '還沒偵測到遊戲伺服器，暫時不上傳',
    noLicense: '沒有授權，無法上傳',
    rejected: '授權未通過，已停止上傳；重新啟動 mogugi 後會再試',
};

const enabled = ref<boolean | null>(null);
const state = ref<DropsState>('off');
const busy = ref(false);
const stateText = computed(() => (state.value === 'off' ? '' : STATE_TEXT[state.value]));

function apply(s: DropsStatus) {
    enabled.value = s.enabled;
    state.value = s.state ?? 'off';
}

async function toggle(on: boolean) {
    if (enabled.value === null || busy.value) return;
    const prev = enabled.value;
    enabled.value = on;
    busy.value = true;
    try {
        apply(await putDrops(on));
    } catch {
        enabled.value = prev;
    } finally {
        busy.value = false;
    }
}

async function refresh() {
    if (busy.value) return;
    try { apply(await getDrops()); } catch { /* keep the last known state */ }
}

let timer = 0;
onMounted(() => {
    void refresh();
    timer = window.setInterval(() => { void refresh(); }, POLL_MS);
});
onUnmounted(() => window.clearInterval(timer));
</script>

<template>
  <div class="contrib" data-contribute>
    <DSwitch
      :model-value="enabled ?? false" :disabled="enabled === null || busy" label="貢獻資料"
      data-contribute-switch @update:model-value="toggle"
    />
    <DTooltip v-if="stateText" :text="stateText" placement="top">
      <span class="dot" :class="{ on: state === 'on' }" :data-contribute-state="state" />
    </DTooltip>
    <DTooltip :text="HELP" placement="top"><i class="mdi mdi-information-outline help" data-contribute-help /></DTooltip>
    <DIconButton icon="mdi-open-in-new" title="開啟出貨紀錄網頁" data-contribute-link @click="openExternal(DROPS_PAGE)" />
  </div>
</template>

<style scoped>
.contrib { flex: none; display: flex; align-items: center; gap: 4px; padding: 6px 8px 6px 12px; border-top: 1px solid var(--c-line); }
.dot { width: 8px; height: 8px; border-radius: 50%; background: var(--c-text-dim); flex: none; }
.dot.on { background: var(--c-ok); }
/* Same box as DIconButton so the ⓘ and the link icon line up. */
.help { display: inline-flex; align-items: center; justify-content: center; width: var(--row-h); height: var(--row-h); line-height: 1; color: var(--c-text-dim); font-size: var(--fs-lg); cursor: help; }
</style>
