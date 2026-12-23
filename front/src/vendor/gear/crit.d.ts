// Types of the vendored crit.js.
import type { GearData } from './data.js';
import type { StatTotal } from './info.js';
import type { Gear } from './normalize.js';
import type { SourceGroup, SourceRow, Stats } from './total.js';

export interface CritCap {
    /** null = the part of the arcana levels was not read. */
    value: number | null;
    parts: { label: string; value: number }[];
    /** Smaller parts that were not read, so the cap may be higher. */
    missing: string[];
}

export interface Crit {
    /** As the game window shows it. */
    panel: number | null;
    cap: CritCap;
    /** What the ego weapon in hand adds over the cap. */
    final: number;
    /** What counts: the smaller of panel and cap, then final. */
    value: number | null;
}

/** null = the code lacks that part; absent = nothing from there. */
export type CapStats = Stats & { critCap?: number | null };

export interface CapColumn {
    key: 'critCap';
    after: 'critRate';
    label: string;
    unit: string;
    /** The whole cap; null when it is not known. */
    value: number | null;
    /** Nothing tells what no source explains. */
    gap: null;
}

/** Copies of the groups with the cap; a part without a row of its own gets one at the end of its group. */
export function withCritCap(groups: SourceGroup[], gear: Gear, data: GearData): {
    groups: (Omit<SourceGroup, 'rows' | 'sum'> & { rows: (Omit<SourceRow, 'stats'> & { stats: CapStats })[]; sum: CapStats })[];
    column: CapColumn;
};

export function critParts(gear: Gear, data: GearData, of: { totals: { critRate: StatTotal }; weaponSet: 'I' | 'II' }):
    { rate: number | null; cap: CritCap; final: number };
export function critOf(parts: { rate: number | null; cap: CritCap; final: number }): Crit;
