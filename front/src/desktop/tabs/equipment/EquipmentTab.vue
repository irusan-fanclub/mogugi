<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import {
    db, enchantInfoMap, enchantNameMap, itemNameMap, itemUpgradeMap, manualFormMap, metalwareMap, skillNameMap,
    ownerCharacterName, ownerEquipment, ownerFarm, ownerProfile, ownerStats, ownerTotems,
} from '@/store';
import { buildTip, displayName, isRelicPocket } from '@/lib/itemTooltip';
import { loadSetting, saveSetting } from '@/lib/settingsStorage';
import { asHolder, makeTooltipDeps } from '@/lib/tooltipDeps';
import { WEAPON_POCKETS, buildBoard, entryByPocket, tipText, type BoardCell } from '@/lib/equipBoard';
import { buildSources, type SourceId, type SourceRow } from '@/lib/gearSources';
import { gearStats, unsortedStats } from '@/lib/gearStats';
import { ARCANA_BY_SKILL } from '@/lib/arcanaTable';
import DButton from '../../ui/DButton.vue';
import DSwitch from '../../ui/DSwitch.vue';
import { useContextMenu, type MenuItem } from '../../ui/useContextMenu';
import { useToast } from '../../ui/useToast';
import CharacterInfo from './CharacterInfo.vue';
import GearCodeBar from './GearCodeBar.vue';
import SourceBoard from './SourceBoard.vue';
import SourceDetail, { type ArcanaSkill } from './SourceDetail.vue';
import SourceTable from './SourceTable.vue';
import StatInfo from './StatInfo.vue';

const ctx = useContextMenu();
const toast = useToast();

const live = computed(() => ({
    equipment: ownerEquipment.value,
    totems: ownerTotems.value,
    panel: ownerStats.value,
    profile: ownerProfile.value,
    farm: ownerFarm.value,
    name: ownerCharacterName.value,
}));
// With auto-update off the page freezes on the last refresh.
const autoFetch = ref(loadSetting('equipmentAutoFetch', true, (v): v is boolean => typeof v === 'boolean'));
const frozen = shallowRef<typeof live.value>({
    equipment: [], totems: null, panel: null, profile: null, farm: null, name: '',
});
function refresh() {
    frozen.value = live.value;
}
const data = computed(() => autoFetch.value ? live.value : frozen.value);
watch(autoFetch, (on, wasOn) => {
    if (wasOn && !on) refresh();
    saveSetting('equipmentAutoFetch', on);
});

// Relic pockets (32-35) keep their effect text in the item description only.
const itemDescMap = ref<Record<number, string>>({});
watch(() => data.value.equipment, async items => {
    try {
        const ids = [...new Set(items.filter(e => isRelicPocket(e.pocket)).map(e => e.item.id))];
        itemDescMap.value = ids.length ? await db.value.getItemDescriptions(ids) : {};
    } catch (e) {
        console.warn('equipment: relic description fetch failed', e);
    }
}, { immediate: true });

const deps = computed(() => makeTooltipDeps({
    itemNameMap: itemNameMap.value,
    enchantNameMap: enchantNameMap.value,
    enchantInfoMap: enchantInfoMap.value,
    metalwareMap: metalwareMap.value,
    manualFormMap: manualFormMap.value,
    itemUpgradeMap: itemUpgradeMap.value,
    itemDescMap: itemDescMap.value,
}));
const entries = computed(() => entryByPocket(data.value.equipment, deps.value));
const totems = computed(() => (data.value.totems ?? []).map(({ eid, item }) => {
    const holder = asHolder(item);
    return { eid, item, name: displayName(holder, deps.value), tip: buildTip(holder, deps.value) };
}));

// Picks both hands for the board, the table and the stats; not remembered.
const weaponSet = ref<0 | 1>(0);
const cells = computed(() => buildBoard(data.value.equipment, weaponSet.value, deps.value, entries.value));
const runes = computed(() => data.value.profile?.ogham ?? null);
const worn = computed(() => !!data.value.profile || !!data.value.equipment.length);
const groups = computed(() => buildSources({
    entries: entries.value, set: weaponSet.value, totems: totems.value, runes: runes.value,
    parts: data.value.panel?.parts,
}));
const stats = computed(() => gearStats(data.value.panel, groups.value));
const unsorted = computed(() => unsortedStats(data.value.panel, groups.value));
const capsUnknown = computed(() => !!data.value.panel?.parts && !data.value.panel.limits);
const classId = computed(() => data.value.profile?.multiClass?.currentClassId ?? 0);

/** Null when the arcana or the ranks were not read. */
const skills = computed((): ArcanaSkill[] | null => {
    const { multiClass, skillRanks } = data.value.profile ?? {};
    if (!multiClass || !skillRanks) return null;
    return Object.entries(skillRanks)
        .filter(([id]) => ARCANA_BY_SKILL[Number(id)] === multiClass.currentClassId)
        .map(([id, rank]) => ({ id, rank, name: skillNameMap.value[Number(id)] ?? `#${id}` }));
});

const rows = computed(() => groups.value.flatMap(g => g.rows));
const picked = ref<SourceId | null>(null);
const selected = computed((): SourceId => rows.value.some(r => r.id === picked.value)
    ? picked.value! : `p:${WEAPON_POCKETS.wl[weaponSet.value]}`);
// A source that disappeared must not take the selection back when it returns.
watch(selected, id => { if (id !== picked.value) picked.value = null; });
const selectedRow = computed(() => rows.value.find(r => r.id === selected.value)!);
const selectedTip = computed(() => {
    const [kind, key] = selected.value.split(':');
    if (kind === 'p') return entries.value.get(Number(key))?.tip ?? null;
    if (kind === 'totem') return totems.value.find(t => t.eid === key)?.tip ?? null;
    return null;
});

async function copy(text: string) {
    try {
        await navigator.clipboard.writeText(text);
        toast.show('已複製');
    } catch {
        toast.show('複製失敗');
    }
}

function slotMenu(e: MouseEvent, c: BoardCell) {
    const en = c.entry;
    const items: MenuItem[] = [
        { label: '複製物品名', disabled: !en, action: () => copy(en!.name) },
        { label: '複製物品 ID', disabled: !en, action: () => copy(String(en!.item.id)) },
        { label: '複製提示文字', disabled: !en, action: () => copy(tipText(en!.name, en!.tip)) },
    ];
    if (c.weapon) {
        items.push({ label: '切換 I／II', disabled: false, action: () => { weaponSet.value = c.set ? 0 : 1; } });
    }
    ctx.open(e, items);
}
function rowMenu(e: MouseEvent, row: SourceRow) {
    // Rune rows have a name too, but it is not an item's.
    if (row.name !== null && !row.id.startsWith('ogham:')) ctx.open(e, [{ label: '複製物品名', action: () => copy(row.name!) }]);
}
</script>

<template>
  <div class="eq">
    <div class="toolbar">
      <span class="wip" data-wip>開發中</span>
      <DSwitch v-model="autoFetch" label="自動更新" />
      <DButton size="sm" data-refresh :disabled="autoFetch" @click="refresh">重新整理</DButton>
      <span class="hint">關閉自動更新後，換裝不會反映到這頁，按重新整理才取得目前裝備。</span>
    </div>

    <GearCodeBar :input="data" @copy="copy" />

    <div class="cols">
      <section class="block">
        <h3 data-block-title>基本資訊</h3>
        <CharacterInfo :name="data.name" :panel="data.panel" :profile="data.profile" />
      </section>
      <section class="block">
        <h3 data-block-title>素質資訊</h3>
        <StatInfo :stats="stats" :class-id="classId" :caps-unknown="capsUnknown" @copy="copy" />
      </section>
      <section class="block">
        <h3 data-block-title>素質來源</h3>
        <SourceBoard
          v-model:set="weaponSet"
          :cells="cells"
          :groups="groups"
          :selected="selected"
          :farm="data.farm"
          :skills="skills"
          :runes="runes"
          :read="!!data.profile && !!data.totems"
          :worn="worn"
          @select="picked = $event"
          @slot-menu="slotMenu"
        />
      </section>
      <!-- Keyed so that another source starts scrolled to the top. -->
      <section :key="selected" class="block detail-block">
        <h3 data-block-title>明細</h3>
        <SourceDetail
          :row="selectedRow"
          :tip="selectedTip"
          :farm="data.farm"
          :skills="skills"
          :runes="runes"
          :worn="worn"
        />
      </section>
    </div>

    <SourceTable class="block" :groups="groups" :stats="stats" :unsorted="unsorted" @row-menu="rowMenu" />
  </div>
</template>

<style scoped>
/* A size container: the layout follows its width, the detail its height. */
.eq {
    container-type: size;
    height: 100%; overflow-y: auto; padding: var(--space-4); box-sizing: border-box; scrollbar-gutter: stable;
}
.toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-4); margin-bottom: var(--space-3); }
.wip {
    flex: none; padding: 0 var(--space-2); border: 1px solid var(--c-warn); border-radius: var(--radius);
    color: var(--c-warn); font-size: var(--fs-sm);
}
.hint { font-size: var(--fs-sm); color: var(--c-text-dim); }
/* One column; two when both fit, never more. */
.cols {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-4);
    margin-bottom: var(--space-4);
}
.block {
    min-width: 0;
    padding: var(--space-4);
    border: 1px solid var(--c-line);
    border-radius: var(--radius);
    background: var(--c-surface);
}
h3 { margin: 0 0 var(--space-3); font-size: var(--fs-md); }
/* 812px = two 400px columns and the gap. */
@container (min-width: 812px) {
    .cols { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    /* The source board is far taller than the window; keep the detail beside it in view. */
    .detail-block { position: sticky; top: 0; align-self: start; max-height: 100cqh; overflow-y: auto; box-sizing: border-box; }
}
</style>
