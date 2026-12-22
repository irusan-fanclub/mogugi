// Types of the vendored circles.js.
import type { Arcana } from './arcana/index.js';
import type { GearData } from './data.js';
import type { Gear } from './normalize.js';

export interface CircleCell {
    /** Ability id; 0 when the circle itself was not found. */
    id: number;
    level: number;
    /** The effect with the number of its level; null when the tables lack it. */
    text: string | null;
}

export interface PickedCircles {
    sets: { relevant: boolean; cells: (CircleCell | null)[] }[];
    /** Index of the set in use. */
    chosen: number | null;
    /** Abilities the tables lack among those looked at. */
    missing: string[];
}

/** Null when the gear has no sets or the arcana takes no circles. */
export function pickCircles(gear: Gear, data: GearData, arcana: Arcana): PickedCircles | null;
