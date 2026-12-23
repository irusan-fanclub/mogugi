// gearModel.ts — the live character run through the vendored gear calculator (pure; no Vue).
import { TABLES, buildGearData, loadGearData, type GearData, type Row } from '@/vendor/gear/data.js';
import { rankText } from '@/vendor/gear/base.js';
import { critOf, critParts, withCritCap, type CapColumn, type Crit } from '@/vendor/gear/crit.js';
import { ARTISAN, DAGDA, artisanDamage, finalTotalText, type FinalDamage } from '@/vendor/gear/final-damage.js';
import { normalizeGear, type Gear } from '@/vendor/gear/normalize.js';
import { sourceTable, type GroupId, type SourceGroup, type SourceRow, type Stats } from '@/vendor/gear/total.js';
import { withSharpness, type SharpnessColumn } from '@/vendor/gear/sharpness.js';
import { itemEffects, totemList } from '@/vendor/gear/sources.js';
import { artisanEffects, echoList, relicList, upgradeEffects } from '@/vendor/gear/bonuses.js';
import { WEAPON_POCKETS } from './equipBoard';
import { buildGear, type GearInput } from './gearCode';
import type { GearStatKey } from './gearStats';

/** The groups the source board lists under 其他加成. */
export const OTHER_SOURCES: GroupId[] = [
    'title', 'skill', 'passive', 'condition', 'blessing', 'talent', 'arcana', 'mastery', 'eweca',
];

export interface GearTotal {
    value: number | null;
    partial?: string;
    capUnknown?: boolean;
}

export interface GearRow {
    /** Unique and stable within a model. */
    key: string;
    label: string;
    name: string | null;
    pocket?: number;
    slot?: number;
    itemId?: number;
    stats: Stats;
    /** Its part of the cap of the critical rate; null when that was not read. Only in capGroups and detailGroups. */
    critCap?: number | null;
    /** Its part of the piercing level; null when that cannot be told. Only in capGroups and detailGroups. */
    sharpness?: number | null;
    /** The second line of the name. */
    sub?: string;
    /** What the row adds up; the row counts them already. */
    children?: { label: string; name: string | null; stats: Stats }[];
    /** Lines that have no stat column. */
    unmapped: number;
    /** A farm model that a better one overrides, so it gives nothing. */
    covered: boolean;
    /** A pet house slot among the farm rows. */
    pet: boolean;
    /** What it gives besides stats, like a multiplier of the finished damage. */
    extra?: string;
    /** On a worn item: its multiplier of the finished damage or that its time is over, or the level of a relic. */
    note?: { label: string; value: string };
    /** Awakenings of an echo stone, those without a stat column too; absent when it has none. */
    awakening?: { name: string; value: string; level: number }[];
    /** Why a farm row gives nothing, in short. */
    state?: string;
    /** The game data lacks its numbers, so it is not counted. */
    noFigure?: boolean;
    /** Texts of enchant lines whose condition is not met. */
    inactive?: string[];
}

/** The module tells a slot without a pet only in its label; the key `pet:…` marks a slot. */
function farmState({ key, label, covered }: SourceRow): string | undefined {
    if (key?.startsWith('pet:') && label.includes('沒有寵物')) return '沒有寵物';
    return covered ? '有更高的，未生效' : undefined;
}

/**
 * Rows that add nothing are dimmed: overridden ones, and farm rows without any stat (a slot without a pet).
 * A pet whose effect has no stat column is still at work.
 */
export const isDimmed = (group: GroupId, row: GearRow) =>
    row.critCap === undefined && (row.covered || (group === 'farm' && !Object.keys(row.stats).length && !(row.pet && row.unmapped)));

export interface GearGroup {
    id: GroupId;
    label: string;
    rows: GearRow[];
    sum: Stats;
    critCap?: number | null;
    sharpness?: number | null;
}

export interface GearModel {
    groups: GearGroup[];
    /** The single items behind a row of the base; the groups count them already. */
    lists: GearGroup[];
    totals: Record<GearStatKey, GearTotal>;
    /** Server sum that no source explains; null when it cannot be told. */
    unclassified: Record<GearStatKey, number | null>;
    /** Multipliers of the finished damage, one line each, and all of them together when there are several. */
    finalDamage: { label: string; value: string }[];
    /** The critical rate with its cap; null while the tables are loading. */
    crit: Crit | null;
    /** The groups with the parts of the cap and of the piercing level, for the source table only. */
    capGroups: GearGroup[];
    capColumn: CapColumn;
    sharpnessColumn: SharpnessColumn;
    /** What the detail lists: the single items where there are some, with the parts of the cap that were read. */
    detailGroups: GearGroup[];
}

export interface GearTables {
    data: GearData;
    failed: string[];
    version: string | null;
}

export interface GearTableSource {
    getGearTable(name: string): Promise<Row[]>;
    getGameVersion(): Promise<string | null>;
}

const loads = new WeakMap<GearTableSource, Promise<GearTables>>();

/** Never rejects. Only a load without failed tables is kept; otherwise the next call reads again. */
export function loadGearTables(db: GearTableSource): Promise<GearTables> {
    let load = loads.get(db);
    if (!load) {
        load = Promise.all([
            loadGearData(name => db.getGearTable(name)),
            db.getGameVersion().catch(() => null),
        ]).then(([{ data, failed }, version]) => {
            if (failed.length) loads.delete(db);
            return { data, failed, version };
        }).catch(() => {
            // Building the data can throw on rows of an unexpected shape.
            loads.delete(db);
            return { data: buildGearData({}), failed: [...TABLES], version: null };
        });
        loads.set(db, load);
    }
    return load;
}

// The module speaks of a pasted code; here the values come from the packets.
export const REWORDED: Record<string, string> = {
    '代碼沒有這一項，當作 0': '沒讀到，當作 0',
    '代碼缺圖騰的數值，請用新版 mogugi 重新複製': '沒讀到圖騰的數值',
};
const reword = (text: string) => REWORDED[text] ?? text;

/**
 * A row on a pocket is keyed by it; a second one there (the ego weapon) gets a suffix.
 * emptyPockets: the module gives an empty slot none, by row index. totemIds: eids in row order.
 */
export function adaptRows(group: SourceGroup, pockets: Map<number, number>, emptyPockets: number[], totemIds: string[]): GearRow[] {
    return group.rows.map((r: SourceRow, index) => {
        const pocket = r.pocket ?? emptyPockets[index];
        let key = r.slot !== undefined ? `ogham:${r.slot}` : `${group.id}:${index}`;
        if (group.id === 'totem') key = `totem:${totemIds[index]}`;
        if (pocket !== undefined) {
            const n = (pockets.get(pocket) ?? 0) + 1;
            pockets.set(pocket, n);
            key = n === 1 ? `p:${pocket}` : `p:${pocket}:${n}`;
        }
        const row: GearRow = {
            key, label: r.rank ? rankText(r.rank) : reword(r.label), name: r.name ? reword(r.name) : null,
            stats: r.stats, unmapped: r.unmapped ?? 0, covered: !!r.covered,
            pet: !!r.key?.startsWith('pet:'),
        };
        if (pocket !== undefined) row.pocket = pocket;
        if (r.slot !== undefined) row.slot = r.slot;
        if (r.itemId != null) row.itemId = r.itemId;
        if (r.children?.length) row.children = r.children;
        if (r.finalDamage) row.extra = `最終傷害 ${times(r.finalDamage)}`;
        const state = group.id === 'farm' ? farmState(r) : undefined;
        if (state) row.state = state;
        if (r.noFigure) row.noFigure = true;
        return row;
    });
}

/** The groups whose rows are worn items, so their effect lines have conditions to tell. */
const ENCHANTED: GroupId[] = ['weapon', 'armour', 'relic', 'aura'];

/** '' for a condition the module has no words for: a clause in ASCII, or its own 條件不明. */
const conditionText = ({ text }: { text: string }) => (/^([\x20-\x7e]*|條件不明)$/.test(text) ? '' : text);

/**
 * The lines whose condition is not met; the module leaves them out without a word, so they are asked from it.
 * artisan: the module counts those lines on weapons and armour only, in rows of their own.
 */
function addConditions(row: GearRow, gear: Gear, data: GearData, artisan: boolean) {
    const entry = gear.items?.find(e => e.pocket === row.pocket);
    if (!entry) return;
    const where = { pocket: entry.pocket };
    const own = [itemEffects(entry, gear, { optionsets: data.optionsets }), upgradeEffects(entry.item, gear, where)];
    const extra = artisan ? [artisanEffects(entry.item, gear, where)] : [];
    const inactive = [...own, ...extra].flatMap(c => c.inactive);
    if (inactive.length) row.inactive = inactive.map(conditionText);
}

/** The columns that are no stats, which the module adds one after the other. */
function addedColumns(groups: SourceGroup[], gear: Gear, data: GearData, weaponSet: 'I' | 'II') {
    const cap = withCritCap(groups, gear, data, weaponSet);
    const sharpness = withSharpness(cap.groups, gear, data, weaponSet);
    return { groups: sharpness.groups, capColumn: cap.column, sharpnessColumn: sharpness.column };
}

/** The module keeps the order of the rows and adds some at the end for the parts that have none. */
function capGroups(groups: GearGroup[], capped: ReturnType<typeof addedColumns>['groups']): GearGroup[] {
    return groups.map((g, i) => {
        const { rows, sum } = capped[i]!;
        return {
            ...g, critCap: sum.critCap, sharpness: sum.sharpness,
            rows: rows.map(({ label, name, sub, itemId, stats: { critCap, sharpness } }, n): GearRow => ({
                ...(g.rows[n] ?? {
                    key: `${g.id}:cap:${n}`, label, name, stats: {}, unmapped: 0, covered: false, pet: false,
                    ...(itemId != null && { itemId }), ...(sub && { sub }),
                }),
                critCap,
                sharpness,
            })),
        };
    });
}

/** As detailGroups() of the module: a list also gets the rows of the cap, which only the group of its name has. */
function detailGroups(lists: GearGroup[], capped: GearGroup[]): GearGroup[] {
    const read = capped.map(g => ({ ...g, rows: g.rows.filter(r => r.critCap !== null) }));
    return [
        ...lists.map((l) => {
            const own = read.find(g => g.id === l.id);
            return own?.critCap ? { ...l, critCap: own.critCap, rows: [...l.rows, ...own.rows.filter(r => r.critCap)] } : l;
        }),
        ...read.filter(g => !lists.some(l => l.id === g.id)),
    ];
}

const times = (percent: number) => `×${Number((1 + percent / 100).toFixed(4))}`;

function finalLines(list: FinalDamage[]): GearModel['finalDamage'] {
    const lines = list.map(f => ({ label: f.name, value: times(f.percent) }));
    return lines.length > 1 ? [...lines, { label: '最終傷害合計', value: finalTotalText(list) }] : lines;
}

/** main: the pocket of the main hand, the only one whose artisan bonus counts. */
function addFinalNote(row: GearRow, gear: Gear, main: number) {
    const item = gear.items?.find(e => e.pocket === row.pocket)?.item;
    if (item?.id === DAGDA.id) row.note = { label: '所有攻擊　最終傷害', value: times(DAGDA.percent) };
    const artisan = row.pocket === main ? artisanDamage(item, gear.capturedAt) : null;
    if (!artisan) return;
    row.note = artisan.active
        ? { label: `${ARTISAN}　最終傷害（到 ${artisan.until}）`, value: times(artisan.percent) }
        : { label: ARTISAN, value: `已過期（${artisan.until.slice(0, 10)}）` };
}

/** What a snapshot did not read, so the numbers lack it. An empty list or 0 is read. */
export function unreadSources(
    { profile, totems, farm, conditions }: Pick<GearInput, 'profile' | 'totems' | 'farm' | 'conditions'>,
): string[] {
    if (!profile) return [];
    const sources: [string, unknown][] = [
        ['農場物品', farm?.recorded ? farm : null],
        ['稱號', profile.titles],
        ['才能', profile.talent],
        ['秘法', profile.multiClass],
        ['技能段位', profile.skillRanks],
        ['歐甘符文', profile.ogham],
        ['精靈武器', profile.egoWeapons],
        ['圖騰', totems],
        ['布蘿妮的祝福', profile.blessing],
        ['活動增益', conditions],
    ];
    return sources.filter(([, value]) => value == null).map(([name]) => name);
}

/** set: 0 = weapon set I, 1 = II. */
export function gearModel(input: GearInput, tables: Pick<GearTables, 'data'>, set: 0 | 1): GearModel {
    const gear = normalizeGear(buildGear(input));
    const table = sourceTable(gear, tables.data, { weaponSet: set ? 'II' : 'I' });
    const pockets = new Map<number, number>();
    const emptyPockets: Partial<Record<GroupId, number[]>> = {
        weapon: [WEAPON_POCKETS.wl[set], WEAPON_POCKETS.wr[set]],
        armour: [8, 5, 6, 7, 9, 16, 17],
        aura: [51, 54],
    };
    // Asked one by one with the module's own rule, so that each row keeps its totem.
    const totemIds = (input.totems ?? [])
        .filter(({ pocket, item }) => totemList(normalizeGear({ totems: [{ pocket, item }] }), tables.data.names).length)
        .map(t => t.eid);
    const groups = table.groups.map(g => {
        const rows = adaptRows(g, pockets, emptyPockets[g.id] ?? [], totemIds);
        rows.forEach(row => {
            if (ENCHANTED.includes(g.id) && row.key === `p:${row.pocket}`) {
                addConditions(row, gear, tables.data, g.id === 'weapon' || g.id === 'armour');
                addFinalNote(row, gear, WEAPON_POCKETS.wl[set]);
            }
        });
        return { id: g.id, label: g.name, rows, sum: g.sum };
    });
    for (const { pocket, value, level } of relicList(gear, tables.data)) {
        const row = groups.find(g => g.id === 'relic')?.rows.find(r => r.key === `p:${pocket}`);
        if (row && value !== null) row.note = { label: '等級', value: level === null ? '不明' : `${level}` };
    }
    for (const { pocket, awakening } of echoList(gear, tables.data)) {
        const row = groups.find(g => g.id === 'echo')?.rows.find(r => r.key === `p:${pocket}`);
        if (row && awakening.length) {
            row.awakening = awakening.map(({ name, code, value, unit, level }) => (
                { name: name?.trim() || code || '效果不明', value: value === null ? '—' : `${value > 0 ? '+' : ''}${value}${unit ?? ''}`, level }));
        }
    }
    const lists = table.lists.map(g => ({ id: g.id, label: g.name, rows: adaptRows(g, new Map(), [], []), sum: g.sum }));
    const totals = Object.fromEntries(Object.entries(table.totals).map(([key, { value, partial, capUnknown }]) => {
        const total: GearTotal = { value };
        if (partial) total.partial = reword(partial);
        if (capUnknown) total.capUnknown = true;
        return [key, total];
    })) as GearModel['totals'];
    const parts = critParts(gear, tables.data, { totals: table.totals, weaponSet: set ? 'II' : 'I' });
    const crit = critOf(parts);
    const { groups: withColumns, ...columns } = addedColumns(table.groups, gear, tables.data, set ? 'II' : 'I');
    const capped = capGroups(groups, withColumns);
    return {
        groups, lists, totals, unclassified: table.unclassified, finalDamage: finalLines(table.finalDamage), crit,
        capGroups: capped, ...columns, detailGroups: detailGroups(lists, capped),
    };
}

/** The same sources and rows with every number unknown, for the time the tables are loading. */
export function blankModel({ groups, lists, totals, unclassified, capGroups, capColumn, sharpnessColumn, detailGroups }: GearModel): GearModel {
    const each = <T, U>(record: Record<string, T>, value: () => U) =>
        Object.fromEntries(Object.keys(record).map(k => [k, value()])) as Record<GearStatKey, U>;
    const blank = (g: GearGroup): GearGroup => ({
        ...g, sum: {}, critCap: undefined, sharpness: undefined,
        rows: g.rows.map(({ critCap: _cap, sharpness: _sharpness, children: _children, awakening: _awakening, inactive: _inactive, extra: _extra, note: _note, ...r }) => ({ ...r, stats: {}, unmapped: 0 })),
    });
    return {
        groups: groups.map(blank),
        lists: lists.map(blank),
        totals: each(totals, () => ({ value: null })),
        unclassified: each(unclassified, () => null),
        finalDamage: [],
        crit: null,
        capGroups: capGroups.map(blank),
        capColumn: { ...capColumn, value: null },
        sharpnessColumn: { ...sharpnessColumn, value: null },
        detailGroups: detailGroups.map(blank),
    };
}
