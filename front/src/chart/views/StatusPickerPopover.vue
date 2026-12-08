<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import StatusIcon from './StatusIcon.vue';

export interface PickerItem { key: string; ccId: number; name: string; icon: string; note: string; tip?: string; used?: boolean }
export interface PickerSection { key: string; label?: string; items: PickerItem[] }

const props = defineProps<{ anchor: HTMLElement | null; sections: PickerSection[]; emptyText: string; caption?: string }>();
const emit = defineEmits<{ pick: [section: string, item: PickerItem]; close: [] }>();

const MENU_W = 720;
const MARGIN = 16;
const el = ref<HTMLElement>();
const input = ref<HTMLInputElement>();
const query = ref('');
const style = ref<Record<string, string>>({});

const needle = computed(() => query.value.trim().toLowerCase());
const shown = computed(() => props.sections
    .map(s => ({ ...s, items: needle.value ? s.items.filter(i => i.name.toLowerCase().includes(needle.value) || String(i.ccId).includes(needle.value)) : s.items }))
    .filter(s => s.items.length));
const hasAny = computed(() => props.sections.some(s => s.items.length));

// Fixed position by the anchor, clamped to the viewport; flips above when there is no room below.
function place() {
    if (!props.anchor) return;
    const r = props.anchor.getBoundingClientRect();
    const w = Math.min(MENU_W, window.innerWidth - 2 * MARGIN);
    const left = Math.max(MARGIN, Math.min(r.left, window.innerWidth - w - MARGIN));
    const below = window.innerHeight - r.bottom - MARGIN;
    const above = r.top - MARGIN;
    const cap = window.innerHeight * 0.6;
    style.value = below >= Math.min(cap, 240) || below >= above
        ? { left: `${left}px`, top: `${r.bottom + 4}px`, maxHeight: `${Math.min(cap, below)}px` }
        : { left: `${left}px`, bottom: `${window.innerHeight - r.top + 4}px`, maxHeight: `${Math.min(cap, above)}px` };
}
// Any scroll outside the popover moves the anchor away from it, so close.
function onScroll(e: Event) {
    if (!el.value?.contains(e.target as Node)) emit('close');
}
// Esc clears the search first; a second Esc closes.
function onKey(e: KeyboardEvent) {
    if (e.key !== 'Escape') return;
    if (query.value) query.value = '';
    else emit('close');
}
function onDocClick(e: MouseEvent) {
    const t = e.target as Node;
    if (!el.value?.contains(t) && !props.anchor?.contains(t)) emit('close');
}
onMounted(() => {
    place();
    input.value?.focus();
    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', onKey);
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', place);
});
onBeforeUnmount(() => {
    document.removeEventListener('click', onDocClick);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', place);
});
</script>

<template>
    <div ref="el" class="menu" data-test="menu" :style="style">
        <input ref="input" v-model="query" class="search" data-test="picker-search" type="text" placeholder="搜尋名稱或編號">
        <div v-if="caption" class="caption" data-test="picker-caption">{{ caption }}</div>
        <div v-if="!hasAny" class="empty">{{ emptyText }}</div>
        <div v-else-if="!shown.length" class="empty" data-test="no-match">沒有符合的狀態</div>
        <template v-for="sec in shown" :key="sec.key">
            <div v-if="sec.label" class="sech" data-test="opt-head">{{ sec.label }}</div>
            <div class="ogrid" data-test="opt-grid">
                <div v-for="o in sec.items" :key="o.key" class="o" data-test="opt" :title="o.tip ?? o.name"
                    :class="{ used: o.used }" @click="emit('pick', sec.key, o)">
                    <StatusIcon :src="o.icon" :name="o.name" :size="16" /><span class="nm">{{ o.name }}</span>
                    <span class="cov">{{ o.note }}</span>
                </div>
            </div>
        </template>
    </div>
</template>

<style scoped>
.menu { background: var(--c-surface-2); border: 1px solid var(--c-line); border-radius: var(--radius); padding: var(--space-3); z-index: 5; position: fixed; box-sizing: border-box; width: min(720px, calc(100vw - 32px)); max-height: 60vh; overflow-y: auto; }
.search { box-sizing: border-box; width: 100%; margin-bottom: var(--space-2); padding: 3px 8px; background: var(--c-bg); color: var(--c-text); border: 1px solid var(--c-line); border-radius: var(--radius); font: inherit; }
.search:focus { outline: none; border-color: var(--c-accent); }
.caption { margin-bottom: var(--space-2); color: var(--c-text-dim); font-size: var(--fs-xs); opacity: 0.8; }
.ogrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 2px; }
.o { display: flex; align-items: center; min-width: 0; padding: var(--space-2) var(--space-3); border-radius: var(--radius); cursor: pointer; }
.nm { margin-left: var(--space-3); font-size: var(--fs-xs); color: var(--c-text-dim); flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sech { font-size: 10px; color: var(--c-text-dim); padding: var(--space-2) var(--space-3) 0; }
.o:hover { background: var(--c-surface); }
.o.used { opacity: 0.5; }
.empty { color: var(--c-text-dim); padding: var(--space-2) var(--space-3); }
.cov { flex: none; margin-left: var(--space-3); white-space: nowrap; color: var(--c-text-dim); font-size: var(--fs-xs); font-family: var(--font-num); }
</style>
