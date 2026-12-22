<script setup lang="ts">
import { ref, watch } from 'vue';
import { encodeGear, type GearInput } from '@/lib/gearCode';
import DButton from '../../ui/DButton.vue';
import DTextField from '../../ui/DTextField.vue';
import { useToast } from '../../ui/useToast';

const props = defineProps<{ input: Omit<GearInput, 'version' | 'now'> }>();
const toast = useToast();
const code = ref('');

let latest = 0;
// Field by field: freezing the page must not re-stamp an unchanged code.
watch([
    () => props.input.equipment, () => props.input.totems, () => props.input.panel,
    () => props.input.profile, () => props.input.farm, () => props.input.name,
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

async function copy() {
    try {
        await navigator.clipboard.writeText(code.value);
        toast.show('已複製');
    } catch {
        toast.show('複製失敗');
    }
}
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
    <DButton data-gear-copy :disabled="!code" @click="copy">複製</DButton>
  </div>
</template>

<style scoped>
.code { display: flex; align-items: center; gap: var(--space-3); margin-bottom: var(--space-4); }
.lab { flex: none; font-size: var(--fs-md); color: var(--c-text-dim); }
.field { flex: 1; min-width: 0; }
</style>
