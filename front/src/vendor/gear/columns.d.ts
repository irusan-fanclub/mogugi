// Types of the vendored columns.js.
import type { GearStatKey } from '@/lib/gearStats';
import type { Arcana } from './arcana/index.js';
import type { CapColumn } from './crit.js';

export type StatGroupId = 'headline' | 'damage' | 'attributes' | 'pools' | 'defence' | 'others';

/** Every stat once; the groups come in the order they are shown. */
export function statGroups(arcana: Arcana): {
    id: StatGroupId;
    keys: GearStatKey[];
}[];

/** Columns of the source table. The cap of the critical rate is the only one that is no stat here. */
export function tableColumns(arcana: Arcana, derived: CapColumn[], withOthers: boolean): { key: GearStatKey | 'critCap'; label: string }[];
