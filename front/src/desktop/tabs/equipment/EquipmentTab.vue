<script setup lang="ts">
import { computed, onActivated, ref, shallowRef, watch } from 'vue';
import {
    db, enchantInfoMap, enchantNameMap, itemNameMap, itemUpgradeMap, manualFormMap, metalwareMap, skillNameMap,
    ownerCharacterName, ownerConditions, ownerEquipment, ownerExtraSets, ownerFarm, ownerMagicCircles, ownerProfile, ownerReads, ownerStats, ownerTotems,
} from '@/store';
import { buildTip, displayName, isRelicPocket } from '@/lib/itemTooltip';
import { loadSetting, saveSetting } from '@/lib/settingsStorage';
import { asHolder, makeTooltipDeps } from '@/lib/tooltipDeps';
import { WEAPON_POCKETS, buildBoard, entryByPocket, tipText, type BoardCell } from '@/lib/equipBoard';
import {
    OTHER_SOURCES, blankModel, gearModel, loadGearTables, type GearRow, type GearTables,
} from '@/lib/gearModel';
import { gearStardust } from '@/lib/gearCode';
import { readItems } from '@/lib/gearReads';
import { circleInfo } from '@/lib/magicCircles';
import { ARCANA_BY_SKILL } from '@/lib/arcanaTable';
import { TABLES, buildGearData } from '@/vendor/gear/data.js';
import type { GroupId } from '@/vendor/gear/total.js';
import DButton from '../../ui/DButton.vue';
import DSwitch from '../../ui/DSwitch.vue';
import { useContextMenu, type MenuItem } from '../../ui/useContextMenu';
import { useToast } from '../../ui/useToast';
import CircleDetail from './CircleDetail.vue';
import CharacterInfo from './CharacterInfo.vue';
import GearCodeBar from './GearCodeBar.vue';
import ReadGuide from './ReadGuide.vue';
import SourceBoard from './SourceBoard.vue';
import SourceDetail, { type ArcanaSkill } from './SourceDetail.vue';
import StardustDetail from './StardustDetail.vue';
import SourceTable from './SourceTable.vue';
import StatInfo from './StatInfo.vue';

const ctx = useContextMenu();
const toast = useToast();

const live = computed(() => ({
    equipment: ownerEquipment.value,
    totems: ownerTotems.value,
    magicCircles: ownerMagicCircles.value,
    extraSets: ownerExtraSets.value,
    reads: ownerReads.value,
    panel: ownerStats.value,
    profile: ownerProfile.value,
    farm: ownerFarm.value,
    name: ownerCharacterName.value,
}));
// With auto-update off the page freezes on the last refresh.
const autoFetch = ref(loadSetting('equipmentAutoFetch', true, (v): v is boolean => typeof v === 'boolean'));
const frozen = shallowRef<typeof live.value>({
    equipment: [], totems: null, magicCircles: null, extraSets: null, reads: null, panel: null, profile: null, farm: null, name: '',
});
// Conditions change far more often, so they are kept apart from the rest: only the model and the code read them.
const frozenConditions = shallowRef<typeof ownerConditions.value>(null);
function refresh() {
    frozen.value = live.value;
    frozenConditions.value = ownerConditions.value;
}
const data = computed(() => autoFetch.value ? live.value : frozen.value);
const conditions = computed(() => autoFetch.value ? ownerConditions.value : frozenConditions.value);
const gearInput = computed(() => ({ ...data.value, conditions: conditions.value }));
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

// Loaded once per database; until then the stats are blank.
const tables = shallowRef<GearTables | null>(null);
function load() {
    loadGearTables(db.value).then(loaded => { tables.value = loaded; });
}
load();
// The tab is kept alive, so opening it again is the chance to read what failed.
onActivated(() => { if (tables.value?.failed.length) load(); });
const NO_TABLES = { data: buildGearData({}) };
const warning = computed(() => {
    const failed = tables.value?.failed;
    if (!failed?.length) return '';
    // All of them failing means there is no game data, and the names would tell a player nothing.
    return failed.length === TABLES.length ? '缺少計算素質用的遊戲資料，素質會少算很多，請把 gamedata 資料夾一起更新'
        : `遊戲資料不完整，素質會少算：${failed.join('、')}`;
});

const reads = computed(() => readItems(gearInput.value));
const lacking = computed(() => reads.value.flatMap(i => i.lacking));

// Picks both hands for the board, the table and the stats; not remembered.
const weaponSet = ref<0 | 1>(0);
const cells = computed(() => buildBoard(data.value.equipment, weaponSet.value, deps.value, entries.value));
const runes = computed(() => data.value.profile?.ogham ?? null);
const worn = computed(() => !!data.value.profile || !!data.value.equipment.length);
// The time only tells whether the artisan bonus of a weapon is over, so it is read again with the next change.
const model = computed(() => {
    const input = { ...gearInput.value, version: __APP_VERSION__, now: new Date() };
    const out = gearModel(input, tables.value ?? NO_TABLES, weaponSet.value);
    return tables.value ? out : blankModel(out);
});
// Worn items and totems go by the names the board shows.
const groups = computed(() => model.value.groups.map(g => ({ ...g, rows: g.rows.map(named) })));
const tableGroups = computed(() => model.value.capGroups.map(g => ({ ...g, rows: g.rows.map(named) })));
// The board shows the single items where the table has only what they add up to.
const sources = computed(() => {
    const { lists } = model.value;
    return [...lists, ...groups.value.filter(g => !lists.some(l => l.id === g.id))];
});
function named(row: GearRow): GearRow {
    let name: string | undefined;
    if (row.key.startsWith('totem:')) name = totems.value.find(t => row.key === `totem:${t.eid}`)?.name;
    else if (row.key === `p:${row.pocket}`) name = entries.value.get(row.pocket!)?.name;
    return name === undefined ? row : { ...row, name };
}
const classId = computed(() => data.value.profile?.multiClass?.currentClassId ?? 0);

const stardust = computed(() => gearStardust(data.value.profile?.stardust, data.value.equipment));
const circles = computed(() => circleInfo(data.value.magicCircles, classId.value, (tables.value ?? NO_TABLES).data));

/** Null when the arcana or the ranks were not read. */
const skills = computed((): ArcanaSkill[] | null => {
    const { multiClass, skillRanks } = data.value.profile ?? {};
    if (!multiClass || !skillRanks) return null;
    return Object.entries(skillRanks)
        .filter(([id]) => ARCANA_BY_SKILL[Number(id)] === multiClass.currentClassId)
        .map(([id, rank]) => ({ id, rank, name: skillNameMap.value[Number(id)] ?? `#${id}` }));
});

const rows = computed(() => groups.value.flatMap(g => g.rows));
const picked = ref<string | null>(null);
const selectable = (id: string) => id === 'farm' || id === 'totem' || id === 'circles'
    || (OTHER_SOURCES.includes(id as GroupId) && sources.value.some(g => g.id === id))
    || (/^(p:\d+$|ogham:)/.test(id) && rows.value.some(r => r.key === id));
const selected = computed(() => picked.value && selectable(picked.value)
    ? picked.value : `p:${WEAPON_POCKETS.wl[weaponSet.value]}`);
// A source that disappeared must not take the selection back when it returns.
watch(selected, id => { if (id !== picked.value) picked.value = null; });
const selectedRow = computed(() => rows.value.find(r => r.key === selected.value));
const selectedGroup = computed(() => {
    const g = model.value.detailGroups.find(x => x.id === selected.value);
    return g && { ...g, rows: g.rows.map(named) };
});
const selectedTip = computed(() => {
    const [kind, key] = selected.value.split(':');
    if (kind === 'p') return entries.value.get(Number(key))?.tip ?? null;
    return null;
});
const totemTips = computed(() => Object.fromEntries(totems.value.map(t => [`totem:${t.eid}`, t.tip])));
const totemsRead = computed(() => !!data.value.profile && !!data.value.totems);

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
function rowMenu(e: MouseEvent, row: GearRow) {
    // Titles, runes and the like have a name too, but it is not an item's.
    if (row.name && row.itemId !== undefined) ctx.open(e, [{ label: '複製物品名', action: () => copy(row.name!) }]);
}
</script>

<template>
  <div class="eq">
    <div class="toolbar">
      <span class="wip" data-wip>開發中</span>
      <DSwitch v-model="autoFetch" label="自動更新" />
      <DButton size="sm" data-refresh :disabled="autoFetch" @click="refresh">重新整理</DButton>
    </div>

    <ReadGuide :items="reads" :replay="data.reads?.replay ?? false" />
    <GearCodeBar :input="gearInput" :lacking="lacking" @copy="copy" />

    <div class="cols">
      <section class="block">
        <h3 data-block-title>基本資訊</h3>
        <CharacterInfo :name="data.name" :panel="data.panel" :profile="data.profile" />
      </section>
      <section class="block">
        <h3 data-block-title>素質資訊</h3>
        <StatInfo
          :totals="model.totals"
          :class-id="classId"
          :final-damage="model.finalDamage"
          :crit="model.crit"
          :sharpness="model.sharpnessColumn.value"
          :loading="!tables"
          :version="tables?.version ?? null"
          :warning="warning"
          @copy="copy"
        />
      </section>
      <section class="block">
        <h3 data-block-title>素質來源</h3>
        <SourceBoard
          v-model:set="weaponSet"
          :cells="cells"
          :groups="sources"
          :selected="selected"
          :farm="data.farm"
          :circles="circles"
          :runes="runes"
          :read="totemsRead"
          :worn="worn"
          :loading="!tables"
          @select="picked = $event"
          @slot-menu="slotMenu"
        />
      </section>
      <!-- Keyed so that another source starts scrolled to the top. -->
      <section :key="selected" class="block detail-block">
        <h3 data-block-title>明細</h3>
        <CircleDetail v-if="selected === 'circles'" :circles="circles" :loading="!tables" />
        <SourceDetail
          v-else
          :row="selectedRow"
          :group="selectedGroup"
          :tip="selectedTip"
          :totem-tips="totemTips"
          :totems-read="totemsRead"
          :farm="data.farm"
          :skills="skills"
          :runes="runes"
          :worn="worn"
        />
        <StardustDetail v-if="selected === 'p:54' && stardust" :stardust="stardust" :data="(tables ?? NO_TABLES).data" />
      </section>
    </div>

    <SourceTable
      class="block"
      :groups="tableGroups"
      :cap="model.capColumn"
      :sharpness="model.sharpnessColumn"
      :totals="model.totals"
      :unclassified="model.unclassified"
      :class-id="classId"
      :warning="warning"
      @row-menu="rowMenu"
    />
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
