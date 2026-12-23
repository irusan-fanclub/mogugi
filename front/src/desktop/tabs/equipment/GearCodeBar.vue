<script setup lang="ts">
import { ref, watch } from 'vue';
import { encodeGear, gearPageUrl, type GearInput } from '@/lib/gearCode';
import { openExternal } from '@/lib/openExternal';
import DButton from '../../ui/DButton.vue';
import DTextField from '../../ui/DTextField.vue';

const props = defineProps<{ input: Omit<GearInput, 'version' | 'now'> }>();
const emit = defineEmits<{ copy: [text: string] }>();
const code = ref('');

// Current life, mana and stamina move all through combat, and a new code drops
// the user's text selection, so they do not count as a change.
const panelKey = () => props.input.panel
    && JSON.stringify({ ...props.input.panel, life: 0, mana: 0, stamina: 0 });

let latest = 0;
// Field by field: freezing the page must not re-stamp an unchanged code.
watch([
    () => props.input.equipment, () => props.input.totems, () => JSON.stringify(props.input.magicCircles), panelKey,
    () => props.input.profile, () => props.input.farm, () => props.input.name,
    () => props.input.conditions,
], async () => {
    const mine = ++latest;
    let next = '';
    // Before the snapshot an encode would claim "no equipment" for unread data.
    if (props.input.profile) {
        try {
            next = await encodeGear({ ...props.input, version: __APP_VERSION__, now: new Date() });
        } catch (e) {
            console.warn('equipment: gear code failed', e);
        }
    }
    if (mine === latest) code.value = next;
}, { immediate: true });
</script>

<template>
  <div class="code" data-gear-code>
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
</template>

<style scoped>
.code { display: flex; align-items: center; gap: var(--space-3); margin-bottom: var(--space-4); }
.lab { flex: none; font-size: var(--fs-md); color: var(--c-text-dim); }
.field { flex: 1; min-width: 0; }
</style>
