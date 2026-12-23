// Types of the vendored total.js.
import type { GearStatKey } from '@/lib/gearStats';
import type { GearData } from './data.js';
import type { StatTotal } from './info.js';
import type { FinalDamage } from './final-damage.js';
import type { Gear } from './normalize.js';
import type { Effect } from './sources.js';

/** A stat without a value has no key. */
export type Stats = Partial<Record<GearStatKey, number>>;

export type GroupId =
    | 'base' | 'weapon' | 'armour' | 'title' | 'relic' | 'echo' | 'ogham' | 'aura'
    | 'farm' | 'totem' | 'skill' | 'passive' | 'condition' | 'blessing' | 'talent' | 'arcana' | 'mastery' | 'eweca' | 'converted';

/** Which fields a row has depends on its group. */
export interface SourceRow {
    label: string;
    /** Undefined for a title whose table row has no name. */
    name: string | null | undefined;
    stats: Stats;
    pocket?: number;
    /** Ogham rune slot, 1-5. */
    slot?: number;
    itemId?: number | null;
    /** Farm rows only. */
    key?: string;
    /** Farm rows only: a better model of its kind gives more, so this one counts for nothing. */
    covered?: boolean;
    /** Ogham rows only. */
    kind?: number;
    text?: string | null;
    /** Lines that have no stat column. */
    unmapped?: number;
    /** A special upgrade whose numbers the game data lacks, so it counts for nothing. */
    noFigure?: boolean;
    /** Battle service, artisan bonus and power of Dagda: % by which the finished damage is multiplied, part of no stat. */
    finalDamage?: number;
    /** Item rows only: enchant conditions that cannot be told and are counted as met. */
    assumed?: number;
    /** Arcana skill rates of the reforges and echo stones. unused: the other of the two gives more, so this counts for nothing. */
    rates?: { name: string; value: number | null; unused?: boolean }[];
    /** Rows of the base with children only: level, explo, skill, arcana or sync. */
    id?: string;
    /** What a row of the base adds up; counted in the row already. */
    children?: { label: string; name: string | null; stats: Stats }[];
    /** Single skills only. */
    rank?: number;
}

export interface SourceGroup {
    id: GroupId;
    name: string;
    note?: string;
    rows: SourceRow[];
    sum: Stats;
}

export interface SourceTable {
    groups: SourceGroup[];
    /** The single items behind a row of the base (skill, arcana): not to be added to the groups. */
    lists: SourceGroup[];
    totals: Record<GearStatKey, StatTotal>;
    /** Server sum that no source explains; null when it cannot be told. */
    unclassified: Record<GearStatKey, number | null>;
    /** What multiplies the finished damage, each by itself. */
    finalDamage: FinalDamage[];
}

export function sourceTable(gear: Gear, data: GearData, options?: {
    weaponSet?: 'I' | 'II';
    manualFarm?: { name: string | null; effects: Effect[] }[];
}): SourceTable;
