<script setup lang="ts">
import { computed } from 'vue';
import { emitDesktop } from '@/lib/desktopBridge';
import { memberCellDisabled, memberRows, storedMember, type MemberFilter, type MemberKey } from '@/lib/memberFilter';
import { OV } from '@/lib/overlayProtocol';
import { liveParty, ownerCharacterName } from '@/store';

const props = defineProps<{ members: MemberFilter[] }>();

const COLS: { key: MemberKey; label: string }[] = [
    { key: 'all', label: '整體' }, { key: 'ccParty', label: '隊伍CC' }, { key: 'cooldown', label: '冷卻' },
];
const rows = computed(() => memberRows(liveParty.value, ownerCharacterName.value));

// The desktop page owns the settings; the checkbox follows the pushed value, not the click.
function onChange(e: Event, name: string, key: MemberKey) {
    const box = e.target as HTMLInputElement;
    box.checked = storedMember(props.members, name)[key];
    void emitDesktop(OV.setMember, { name, key, value: !box.checked });
}
</script>

<template>
  <div class="ov-member-panel" data-member-panel @pointerdown.stop>
    <div class="mp-grid mp-head">
      <span class="mp-name">角色</span>
      <span v-for="c in COLS" :key="c.key" class="mp-cell">{{ c.label }}</span>
    </div>
    <div v-for="r in rows" :key="r.name" class="mp-grid" data-member-row>
      <span class="mp-name">{{ r.name }}<template v-if="r.isSelf">（自己）</template></span>
      <span v-for="c in COLS" :key="c.key" class="mp-cell">
        <input
          type="checkbox" :checked="storedMember(members, r.name)[c.key]"
          :disabled="memberCellDisabled(members, r.name, c.key, r.isSelf)"
          :data-cell="c.key" :aria-label="`${r.name} ${c.label}`"
          @change="onChange($event, r.name, c.key)"
        >
      </span>
    </div>
    <p v-if="!rows.length" class="mp-empty">沒有隊伍</p>
  </div>
</template>
