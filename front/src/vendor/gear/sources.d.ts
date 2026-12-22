// Types of the vendored sources.js (only what this app imports).
import type { GearStatKey } from '@/lib/gearStats';
import type { Gear, GearEntry } from './normalize.js';

export interface Effect {
    stat: GearStatKey;
    value: number;
}

export interface TotemRow {
    itemId: number;
    name: string | null;
    effects: Effect[];
    /** Metadata that has no stat column, as text. */
    unmapped: string[];
}

/** Totems that give nothing are left out. names: item id to name, as GearData.names. */
export function totemList(gear: Pick<Gear, 'totems'>, names: Record<number, string | undefined>): TotemRow[];

/** open: conditions that cannot be told, taken as met; inactive: conditions the character does not meet. */
export function itemEffects(entry: GearEntry, gear: Gear, options?: { optionsets?: Record<string, object | undefined> }): {
    open: { text: string }[];
    inactive: { text: string }[];
};
