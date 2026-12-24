<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { LONG_CODE, encodeGear, gearPageUrl, minuteOf, optionalSets, type GearInput } from '@/lib/gearCode';
import { READ_SETTINGS_AGAIN } from '@/lib/loginSettings';
import { openExternal } from '@/lib/openExternal';
import type { ownerExtraSet } from '@/protocols';
import DButton from '../../ui/DButton.vue';
import DCheckbox from '../../ui/DCheckbox.vue';
import DTextField from '../../ui/DTextField.vue';

const props = defineProps<{ input: Omit<GearInput, 'version' | 'now' | 'skippedSets'> }>();
const emit = defineEmits<{ copy: [text: string] }>();
const code = ref('');

// Kept as what is left out, so that a set filled later is in the code.
const skipped = ref<number[]>([]);
watch(() => props.input.name, () => { skipped.value = []; });
const picking = ref(false);
/** Not read, the page cannot tell which slots a switch replaces. */
const ticksUnread = computed(() => (props.input.extraSets?.sets ?? []).every(s => s.swap === undefined));
const sets = computed(() => optionalSets(props.input.extraSets));
/** The set in use is always in the code. */
const inUse = computed(() => (props.input.extraSets?.sets ?? []).find(s => s.index === props.input.extraSets!.active));
const total = computed(() => sets.value.length + (inUse.value ? 1 : 0));
const count = computed(() => chosen.value.length + (inUse.value ? 1 : 0));
const note = computed(() => {
    if (!count.value) return '不包含額外裝備欄';
    return `包含額外裝備欄 ${count.value} 組${count.value < total.value ? `（共 ${total.value} 組）` : ''}`;
});
const chosen = computed(() => sets.value.filter(s => !skipped.value.includes(s.index)));
function toggle(index: number, on: boolean) {
    skipped.value = on ? skipped.value.filter(i => i !== index) : [...skipped.value, index];
}
function toggleAll(on: boolean) {
    skipped.value = on ? [] : sets.value.map(s => s.index);
}
/** The name the player gave, or what the game shows for a set without one. */
const setLabel = ({ index, name }: ownerExtraSet) => name || `${index + 1}號`;

// Current life, mana and stamina move all through combat, and a new code drops
// the user's text selection, so they do not count as a change.
const panelKey = () => props.input.panel
    && JSON.stringify({ ...props.input.panel, life: 0, mana: 0, stamina: 0 });

let latest = 0;
// Field by field: freezing the page must not re-stamp an unchanged code.
watch([
    () => props.input.equipment, () => props.input.totems, () => JSON.stringify(props.input.magicCircles), panelKey,
    () => props.input.profile, () => props.input.farm, () => props.input.name,
    () => props.input.conditions, () => props.input.extraSets, skipped,
], async () => {
    const mine = ++latest;
    let next = '';
    // Before the snapshot an encode would claim "no equipment" for unread data.
    if (props.input.profile) {
        try {
            next = await encodeGear({ ...props.input, skippedSets: skipped.value, version: __APP_VERSION__, now: new Date() });
        } catch (e) {
            console.warn('equipment: gear code failed', e);
        }
    }
    if (mine === latest) code.value = next;
}, { immediate: true });
</script>

<template>
  <div class="bar" data-gear-code>
    <div class="code">
      <label class="lab" for="gear-code">裝備代碼</label>
      <DTextField
        id="gear-code"
        class="field"
        readonly
        :model-value="code"
        :disabled="!input.profile"
        :placeholder="input.profile ? '' : '換頻後會出現'"
        @focus="($event.target as HTMLInputElement).select()"
      />
      <DButton data-gear-copy :disabled="!code" @click="emit('copy', code)">複製</DButton>
      <DButton data-gear-open :disabled="!code" @click="openExternal(gearPageUrl(code))">在網頁開啟</DButton>
    </div>
    <div v-if="code && total" class="extra">
      <span data-extra-note>{{ note }}</span>
      <DButton v-if="sets.length" size="sm" data-extra-pick :aria-expanded="picking" @click="picking = !picking">{{ picking ? '收合' : '選擇組別' }}</DButton>
    </div>
    <p v-if="code && total && ticksUnread" class="warn" data-extra-unread>
      還沒讀到各組的替換勾選，網頁無法確定切換時會換掉哪些裝備。請開著 mogugi，{{ READ_SETTINGS_AGAIN }}。
    </p>
    <div v-if="code && sets.length && picking" class="sets" data-extra-sets>
      <DCheckbox
        label="全部"
        :model-value="chosen.length === sets.length"
        :indeterminate="chosen.length > 0 && chosen.length < sets.length"
        @update:model-value="toggleAll"
      />
      <DCheckbox v-if="inUse" data-extra-in-use :label="`${setLabel(inUse)}（使用中，一定會放）`" :model-value="true" disabled />
      <DCheckbox
        v-for="s in sets"
        :key="s.index"
        :data-extra-set="s.index"
        :label="setLabel(s)"
        :model-value="!skipped.includes(s.index)"
        @update:model-value="toggle(s.index, $event)"
      />
    </div>
    <p v-if="code && sets.length && picking" class="hint" data-extra-hint>
      {{ input.extraSets?.settingsAt ? `勾選讀取時間 ${minuteOf(input.extraSets.settingsAt)}。` : '' }}在遊戲改過勾選的話，要{{ READ_SETTINGS_AGAIN }}；改過稱號的話，換頻就會更新。
    </p>
    <p v-if="code.length > LONG_CODE" class="warn" data-gear-long>
      代碼太長，「在網頁開啟」可能打不開。{{ chosen.length ? '可以少放幾組額外裝備欄，或' : '請' }}按「複製」後到網頁貼上。
    </p>
  </div>
</template>

<style scoped>
.bar { margin-bottom: var(--space-4); }
.code { display: flex; align-items: center; gap: var(--space-3); }
.lab { flex: none; font-size: var(--fs-md); color: var(--c-text-dim); }
.field { flex: 1; min-width: 0; }
.extra { display: flex; align-items: center; gap: var(--space-3); margin-top: var(--space-2); color: var(--c-text-dim); font-size: var(--fs-sm); }
.sets { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 0 var(--space-4); margin-top: var(--space-2); }
.sets > * { text-align: left; }
.hint { margin: var(--space-2) 0 0; color: var(--c-text-dim); font-size: var(--fs-sm); }
.warn { margin: var(--space-2) 0 0; color: var(--c-warn); font-size: var(--fs-sm); }
</style>
