// Types of the vendored columns.js.
import type { GearStatKey } from '@/lib/gearStats';
import type { Arcana } from './arcana/index.js';

export type StatGroupId = 'headline' | 'damage' | 'attributes' | 'pools' | 'defence' | 'others';

/** Every stat once; the groups come in the order they are shown. */
export function statGroups(arcana: Arcana): {
    id: StatGroupId;
    keys: GearStatKey[];
}[];

/** Columns of the source table. This app has no derived numbers, so it passes []. */
export function tableColumns(arcana: Arcana, derived: [], withOthers: boolean): { key: GearStatKey }[];
