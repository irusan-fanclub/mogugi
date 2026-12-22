// gearModel.ts — the live character run through the vendored gear calculator (pure; no Vue).
import { TABLES, buildGearData, loadGearData, type GearData, type Row } from '@/vendor/gear/data.js';
import { normalizeGear } from '@/vendor/gear/normalize.js';
import { sourceTable, type GroupId, type SourceGroup, type SourceRow, type Stats } from '@/vendor/gear/total.js';
import { buildGear, type GearInput } from './gearCode';
import type { GearStatKey } from './gearStats';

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
    /** Already counted in the character base, so not added. */
    inBase: boolean;
    stats: Stats;
    /** Lines that have no stat column. */
    unmapped: number;
}

export interface GearGroup {
    id: GroupId;
    label: string;
    note?: string;
    /** It has rows and all of them are in the base. */
    inBase: boolean;
    rows: GearRow[];
    sum: Stats;
}

export interface GearModel {
    groups: GearGroup[];
    totals: Record<GearStatKey, GearTotal>;
    /** Server sum that no source explains; null when it cannot be told. */
    unclassified: Record<GearStatKey, number | null>;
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

// The module's texts assume a pasted code; here the values come from the packets.
const REWORDED: Record<string, string> = {
    由代碼帶入: '由封包帶入',
    '代碼沒有這一項，當作 0': '沒讀到，當作 0',
};
const reword = (text: string) => REWORDED[text] ?? text;

/** A row on a pocket is keyed by it; a second one there (the ego weapon) gets a suffix. */
function adaptRows(group: SourceGroup, pockets: Map<number, number>): GearRow[] {
    return group.rows.map((r: SourceRow, index) => {
        let key = r.slot !== undefined ? `ogham:${r.slot}` : `${group.id}:${index}`;
        if (r.pocket !== undefined) {
            const n = (pockets.get(r.pocket) ?? 0) + 1;
            pockets.set(r.pocket, n);
            key = n === 1 ? `p:${r.pocket}` : `p:${r.pocket}:${n}`;
        }
        const row: GearRow = {
            key, label: reword(r.label), name: r.name ? reword(r.name) : null,
            inBase: !!r.inBase, stats: r.stats, unmapped: r.unmapped ?? 0,
        };
        if (r.pocket !== undefined) row.pocket = r.pocket;
        if (r.slot !== undefined) row.slot = r.slot;
        if (r.itemId != null) row.itemId = r.itemId;
        return row;
    });
}

/** set: 0 = weapon set I, 1 = II. */
export function gearModel(input: GearInput, tables: Pick<GearTables, 'data'>, set: 0 | 1): GearModel {
    const table = sourceTable(normalizeGear(buildGear(input)), tables.data, { weaponSet: set ? 'II' : 'I' });
    const pockets = new Map<number, number>();
    const groups = table.groups.map(g => {
        const rows = adaptRows(g, pockets);
        const group: GearGroup = {
            id: g.id, label: g.name, inBase: rows.length > 0 && rows.every(r => r.inBase), rows, sum: g.sum,
        };
        if (g.note) group.note = reword(g.note);
        return group;
    });
    const totals = Object.fromEntries(Object.entries(table.totals).map(([key, { value, partial, capUnknown }]) => {
        const total: GearTotal = { value };
        if (partial) total.partial = partial;
        if (capUnknown) total.capUnknown = true;
        return [key, total];
    })) as GearModel['totals'];
    return { groups, totals, unclassified: table.unclassified };
}
