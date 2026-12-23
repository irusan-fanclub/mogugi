// Types of the vendored sharpness.js (only what this app imports).
import type { CapStats, withCritCap } from './crit.js';
import type { GearData } from './data.js';
import type { Gear } from './normalize.js';

type Groups = ReturnType<typeof withCritCap>['groups'];

export interface SharpnessColumn {
    key: 'sharpness';
    after: 'armorPierce';
    label: string;
    unit: string;
    /** The worn items together; null when the main hand has no level of its own. */
    value: number | null;
}

/** null = not known; absent = nothing from there. */
export type SharpnessStats = CapStats & { sharpness?: number | null };

/** Copies of the groups with the piercing level; the order of the rows stays, and an item without a row gets one at the end of the armour. */
export function withSharpness(groups: Groups, gear: Gear, data: GearData, weaponSet: 'I' | 'II'): {
    groups: (Omit<Groups[number], 'rows' | 'sum'> & { rows: (Omit<Groups[number]['rows'][number], 'stats'> & { stats: SharpnessStats })[]; sum: SharpnessStats })[];
    column: SharpnessColumn;
};
