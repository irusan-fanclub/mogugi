// Types of the vendored columns.js.
import type { GearStatKey } from '@/lib/gearStats';
import type { Arcana } from './arcana/index.js';
import type { CapColumn } from './crit.js';
import type { SharpnessColumn } from './sharpness.js';

export type StatGroupId = 'headline' | 'damage' | 'attributes' | 'pools' | 'defence' | 'others';

/** Every stat once; the groups come in the order they are shown. */
export function statGroups(arcana: Arcana): {
    id: StatGroupId;
    keys: GearStatKey[];
}[];

/** Columns of the source table. The cap of the critical rate and the piercing level are no stats. */
export function tableColumns(arcana: Arcana, derived: (CapColumn | SharpnessColumn)[], withOthers: boolean): { key: GearStatKey | 'critCap' | 'sharpness'; label: string }[];
