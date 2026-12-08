<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import type { eventGameMessage } from '@/protocols';
import { getChatDay, getChatDays, searchChat, type ChatHit } from '@/lib/chatApi';
import { badgeWidth, buildRows, rowVisible, type ChatRow } from '@/lib/chatDisplay';
import { classify, isKindVisible, kindById, type ChatGroup, type KindVisibility } from '@/lib/chatKinds';
import { chatEpoch, liveGameMessages, localDate, mergeDay, pruneGameMessagesBefore } from '@/lib/chatStore';
import { loadSetting, saveSetting } from '@/lib/settingsStorage';
import { useLicenseGuard, useSession } from '../../session';
import DButton from '../../ui/DButton.vue';
import DSegmented from '../../ui/DSegmented.vue';
import DSelect from '../../ui/DSelect.vue';
import DTextField from '../../ui/DTextField.vue';
import DVirtualList from '../../ui/DVirtualList.vue';
import ChatContribute from './ChatContribute.vue';
import ChatFilterBar from './ChatFilterBar.vue';
import ChatKindSettings from './ChatKindSettings.vue';
import ChatMessageRow from './ChatMessageRow.vue';

const ROW_H = 24;
const SEARCH_DELAY_MS = 250;
type Scope = 'day' | 'range' | 'all';

const session = useSession();
const guard = useLicenseGuard();
const replaying = computed(() => session.source.value?.Mode === 'replay');
const todayOf = () => localDate(Date.now() / 1000);
const today = ref(todayOf());

// --- display settings (only overrides are stored) ---
const isRecord = (v: unknown): v is KindVisibility =>
    typeof v === 'object' && v !== null && !Array.isArray(v) && Object.values(v).every(x => typeof x === 'boolean');
const visibility = ref<KindVisibility>(loadSetting('chatKindVisibility', {}, isRecord));
function setVisibility(next: KindVisibility) {
    visibility.value = next;
    saveSetting('chatKindVisibility', next);
}
function toggleKind(id: string) {
    const next = { ...visibility.value };
    const want = !isKindVisible(id, next);
    if (want === kindById(id)?.defaultVisible) delete next[id];
    else next[id] = want;
    setVisibility(next);
}

// --- data ---
const days = ref<Array<{ date: string; bytes: number }>>([]);
const curDate = ref(today.value);
const fileEvents = ref<eventGameMessage[]>([]);
const error = ref('');
const dayList = computed(() => (days.value.some(d => d.date === today.value) ? days.value : [{ date: today.value, bytes: 0 }, ...days.value]));
const monthOf = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}`;
const mmdd = (d: string) => `${d.slice(4, 6)}/${d.slice(6, 8)}`;
const followable = computed(() => replaying.value || curDate.value === today.value);

const events = computed<eventGameMessage[]>(() => {
    if (replaying.value) return liveGameMessages.value.slice().sort((a, b) => a.AtMs - b.AtMs);
    if (curDate.value === today.value) return mergeDay(fileEvents.value, liveGameMessages.value, today.value);
    return fileEvents.value;
});
const allRows = computed(() => buildRows(events.value));
const kindCounts = computed(() => {
    const c: Record<string, number> = {};
    for (const r of allRows.value) c[r.kind.id] = (c[r.kind.id] ?? 0) + 1;
    return c;
});

let daySeq = 0;
async function loadDay(date: string) {
    const my = ++daySeq;
    fileEvents.value = [];
    error.value = '';
    try {
        const list = await getChatDay(date);
        if (my === daySeq) fileEvents.value = list;
    } catch (e) {
        if (guard(e) || my !== daySeq) return;
        console.error('chat day failed', e);
        if (date !== today.value) error.value = '無法載入這一天的訊息，請稍後再試。';
    }
}
async function loadDays() {
    try {
        days.value = await getChatDays();
        const sorted = dayList.value.map(d => d.date);
        rangeTo.value = sorted[0];
        rangeFrom.value = sorted[Math.min(6, sorted.length - 1)];
    } catch (e) {
        if (!guard(e)) console.error('chat days failed', e);
    }
}

// --- filters ---
const group = ref<ChatGroup | 'all'>('all');
const sub = ref('');
const q = ref('');
const who = ref('');
const scope = ref<Scope>('day');
const rangeFrom = ref(today.value);
const rangeTo = ref(today.value);
const settingsOpen = ref(false);
const SCOPES: Array<{ value: Scope; label: string }> = [
    { value: 'day', label: '當天' }, { value: 'range', label: '範圍' }, { value: 'all', label: '全部' },
];
const dayItems = computed(() => dayList.value.map(d => ({ value: d.date, title: `${d.date.slice(0, 4)}/${mmdd(d.date)}` })));

function kindPass(row: ChatRow): boolean {
    if (sub.value) return row.kind.id === sub.value || row.alsoKinds.includes(sub.value);
    if (!rowVisible(row, visibility.value)) return false;
    return group.value === 'all' || row.kind.group === group.value;
}
function textPass(e: eventGameMessage): boolean {
    if (who.value && e.From !== who.value) return false;
    const needle = q.value.trim().toLowerCase();
    return !needle || `${e.From}${e.Message}`.toLowerCase().includes(needle);
}
const shown = computed(() => allRows.value.filter(r => kindPass(r) && textPass(r.e)));

// --- cross-day search ---
const crossSearch = computed(() => !replaying.value && scope.value !== 'day' && (q.value.trim() !== '' || who.value !== ''));
const hits = ref<ChatHit[]>([]);
const badgeW = computed(() => badgeWidth(crossSearch.value ? hits.value.map(h => classify(h.event)) : shown.value.map(r => r.kind)));
const searching = ref(false);
let searchTimer = 0;
let searchSeq = 0;
async function runSearch() {
    const my = ++searchSeq;
    searching.value = true;
    const [from, to] = [rangeFrom.value, rangeTo.value].sort();
    try {
        const res = await searchChat(
            { q: q.value.trim(), name: who.value, ...(scope.value === 'range' ? { from, to } : {}) },
            e => kindPass({ e, kind: classify(e), alsoKinds: [], index: 0 }),
            undefined,
            () => my === searchSeq,
        );
        if (my === searchSeq) hits.value = res;
    } catch (e) {
        if (!guard(e)) console.error('chat search failed', e);
        if (my === searchSeq) hits.value = [];
    } finally {
        if (my === searchSeq) searching.value = false;
    }
}
function scheduleSearch() {
    clearTimeout(searchTimer);
    searchSeq++;
    if (!crossSearch.value) { hits.value = []; searching.value = false; return; }
    searching.value = true;
    searchTimer = window.setTimeout(() => void runSearch(), SEARCH_DELAY_MS);
}
watch([q, who, scope, rangeFrom, rangeTo, sub, group, visibility], scheduleSearch);
onBeforeUnmount(() => { clearTimeout(searchTimer); clearTimeout(flashTimer); });

// --- list: follow, jump, flash ---
const vlist = ref<{ scrollToIndex(i: number): void }>();
const follow = ref(true);
const pending = ref(0);
const flashAt = ref(-1);
let flashTimer = 0;

function toBottom() {
    follow.value = true;
    pending.value = 0;
    void nextTick(() => vlist.value?.scrollToIndex(shown.value.length));
}
function onScroll(ev: Event) {
    const el = ev.target as HTMLElement;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 4;
    if (atBottom) { follow.value = true; pending.value = 0; } else follow.value = false;
}
watch(() => shown.value.length, (n, o) => {
    if (!followable.value) return;
    if (follow.value) toBottom();
    else if (n > o) pending.value += n - o;
});

const eventKey = (e: eventGameMessage) => `${e.AtMs}|${e.Id}|${e.Message}`;
async function jumpTo(hit: ChatHit) {
    if (window.getSelection()?.toString()) return; // drag-selecting text, not a click
    // Stop following first: clearing the filters grows the list and would scroll to the bottom.
    follow.value = false;
    q.value = ''; who.value = ''; scope.value = 'day';
    if (hit.date !== curDate.value) {
        curDate.value = hit.date;
        await loadDay(hit.date);
    }
    await nextTick();
    pending.value = 0;
    const key = eventKey(hit.event);
    let at = shown.value.findIndex(r => eventKey(r.e) === key);
    if (at < 0) at = shown.value.findIndex(r => r.index === hit.index);
    if (at < 0) return;
    follow.value = false;
    vlist.value?.scrollToIndex(Math.max(0, at - 5));
    flashAt.value = at;
    clearTimeout(flashTimer);
    flashTimer = window.setTimeout(() => { flashAt.value = -1; }, 2000);
}

async function pickDay(date: string) {
    if (date === curDate.value && !replaying.value) return;
    curDate.value = date;
    toBottom();
    await loadDay(date);
}

// Midnight rollover: a timer and the newest live message both advance `today`.
async function setToday(next: string) {
    if (next <= today.value) return;
    const wasOnToday = curDate.value === today.value;
    today.value = next;
    if (!replaying.value) pruneGameMessagesBefore(next);
    if (wasOnToday) { curDate.value = next; fileEvents.value = []; }
    await Promise.all([loadDays(), wasOnToday ? loadDay(next) : Promise.resolve()]);
}
const dayTimer = window.setInterval(() => { if (!replaying.value) void setToday(todayOf()); }, 30_000);
onBeforeUnmount(() => clearInterval(dayTimer));
watch(() => liveGameMessages.value.length, n => {
    const last = liveGameMessages.value[n - 1];
    if (last && !replaying.value) void setToday(localDate(last.At));
});

// The store was cleared (source change or reconnect): messages flushed since the
// last load now live only in today's file.
watch(chatEpoch, () => {
    if (!replaying.value && curDate.value === today.value) void loadDay(today.value);
});

watch(replaying, async r => {
    scope.value = 'day';
    if (r) { toBottom(); return; }
    today.value = todayOf();
    curDate.value = today.value;
    toBottom();
    await Promise.all([loadDays(), loadDay(today.value)]);
}, { immediate: true });

const hitDate = (h: ChatHit) => mmdd(h.date);
const hitRow = (h: ChatHit): ChatRow => ({ e: h.event, kind: classify(h.event), alsoKinds: [], index: h.index });
const liveText = computed(() => {
    if (replaying.value) return '重播中';
    if (curDate.value !== today.value) return '過去的紀錄';
    return follow.value ? '● 即時' : '⏸ 已暫停（往上捲中）';
});
</script>

<template>
  <div class="chat">
    <aside class="side" data-side>
      <div class="days">
        <div v-if="replaying" class="replaying">重播中</div>
        <template v-else>
          <template v-for="(d, i) in dayList" :key="d.date">
            <div v-if="i === 0 || monthOf(dayList[i - 1].date) !== monthOf(d.date)" class="m">{{ monthOf(d.date) }}</div>
            <div class="d" :class="{ on: d.date === curDate }" :data-day="d.date" @click="pickDay(d.date)">
              <span>{{ mmdd(d.date) }}{{ d.date === today ? '（今天）' : '' }}</span>
            </div>
          </template>
        </template>
      </div>
      <ChatContribute />
    </aside>

    <div class="main">
      <div class="toolbar">
        <DTextField v-model="q" class="search" clearable placeholder="搜尋訊息…" data-search />
        <DSegmented v-model="scope" :options="SCOPES" :disabled="replaying" data-scope />
        <span v-if="scope === 'range' && !replaying" class="range">
          <DSelect v-model="rangeFrom" class="w-date" :items="dayItems" aria-label="起始日期" />到
          <DSelect v-model="rangeTo" class="w-date" :items="dayItems" aria-label="結束日期" />
        </span>
        <span v-if="who" class="namef" data-name-filter>只看：{{ who }} <b data-name-clear @click="who = ''">✕</b></span>
        <span class="live" :class="{ off: !followable || !follow }">{{ liveText }}</span>
        <DButton size="sm" data-settings @click="settingsOpen = true"><i class="mdi mdi-cog-outline" /> 分頁設定</DButton>
      </div>

      <ChatFilterBar
        v-model:group="group" v-model:sub="sub" :visibility="visibility" :kind-counts="kindCounts"
        @toggle="toggleKind" @reset="setVisibility({})"
      />

      <div class="body" :style="{ '--badge-w': badgeW }" data-body>
        <template v-if="crossSearch">
          <div class="shead">
            在{{ scope === 'all' ? '全部日期' : '選定範圍' }}裡找到 {{ hits.length }} 則，新的在上面；點一則跳到那天的那個位置。數量多時只先列前 500 則。
          </div>
          <div v-if="searching" class="empty">搜尋中…</div>
          <div v-else-if="!hits.length" class="empty">沒有符合的訊息</div>
          <DVirtualList v-else :items="hits" :item-height="ROW_H" class="list">
            <template #default="{ item }">
              <ChatMessageRow :row="hitRow(item)" :q="q" hit :date="hitDate(item)" @name="who = $event" @click="jumpTo(item)" />
            </template>
          </DVirtualList>
        </template>
        <template v-else>
          <div v-if="error" class="empty" data-error>{{ error }}</div>
          <div v-else-if="!shown.length" class="empty">沒有符合的訊息</div>
          <DVirtualList v-else ref="vlist" :items="shown" :item-height="ROW_H" class="list" @scroll.passive="onScroll">
            <template #default="{ item, index }">
              <ChatMessageRow :row="item" :q="q" :flash="index === flashAt" @name="who = $event" />
            </template>
          </DVirtualList>
          <button v-if="followable && !follow && shown.length" type="button" class="jump" data-jump @click="toBottom">
            ▼ 回到最新<template v-if="pending">（{{ pending }} 則新訊息）</template>
          </button>
        </template>
      </div>
    </div>

    <ChatKindSettings v-model="settingsOpen" :visibility="visibility" :kind-counts="kindCounts" @toggle="toggleKind" @reset="setVisibility({})" />
  </div>
</template>

<style scoped>
.chat { display: flex; height: 100%; min-height: 0; }
.side { width: 160px; flex: none; border-right: 1px solid var(--c-line); background: var(--c-bg-deep); display: flex; flex-direction: column; min-height: 0; }
.days { flex: 1; min-height: 0; overflow: auto; }
.side .m { padding: 8px 12px 2px; font-size: 11px; color: var(--c-text-dim); }
.side .d { padding: 6px 12px; font-size: var(--fs-md); color: var(--c-text-dim); cursor: pointer; border-left: 2px solid transparent; }
.side .d:hover { color: var(--c-text); }
.side .d.on { background: var(--c-surface); color: var(--c-text); border-left-color: var(--c-accent); }
.replaying { padding: 12px; color: var(--c-accent); font-size: var(--fs-md); }
.main { flex: 1; display: flex; flex-direction: column; min-width: 0; }
.toolbar { display: flex; gap: var(--space-3); padding: var(--space-3) var(--space-4) var(--space-2); align-items: center; flex-wrap: wrap; }
.search { width: 240px; }
.range { display: inline-flex; gap: 4px; align-items: center; font-size: var(--fs-sm); color: var(--c-text-dim); }
.w-date { width: 120px; }
.namef { display: inline-flex; align-items: center; gap: 6px; font-size: var(--fs-sm); border: 1px solid var(--c-share); color: var(--c-share); border-radius: 11px; padding: 2px 8px; }
.namef b { cursor: pointer; font-weight: normal; }
.live { margin-left: auto; font-size: var(--fs-sm); color: var(--c-ok); }
.live.off { color: var(--c-text-dim); }
.body { flex: 1; min-height: 0; position: relative; display: flex; flex-direction: column; border-top: 1px solid var(--c-line); }
.list { flex: 1; }
.shead { padding: 6px var(--space-4); font-size: var(--fs-sm); color: var(--c-text-dim); border-bottom: 1px solid var(--c-line); background: var(--c-bg-deep); }
.empty { padding: 40px; text-align: center; color: var(--c-text-dim); }
.jump {
    position: absolute; right: 24px; bottom: 12px; background: var(--c-accent); color: #1a1205; border: 0;
    border-radius: 14px; padding: 5px 14px; cursor: pointer; font: inherit; font-size: var(--fs-sm); box-shadow: 0 2px 8px #0008;
}
</style>
