// Types of the vendored bonuses.js (only what this app imports).
import type { GearData } from './data.js';
import type { Gear, GearItem } from './normalize.js';
import type { itemEffects } from './sources.js';

/** The conditions of the lines, as itemEffects() tells them. */
type Conditions = ReturnType<typeof itemEffects>;

export function artisanEffects(item: GearItem, gear: Gear, where?: { pocket?: number }): Conditions;

/** The worn relics with an option. level: 1 to 10, null when the number is no whole level. */
export function relicList(gear: Gear, data: GearData): { pocket: number; value: number | null; level: number | null }[];

/** The worn echo stones. name and value are null when the game data lacks them; a value may be negative. */
export function echoList(gear: Gear, data: GearData): {
    pocket: number;
    awakening: { level: number; name: string | null; code: string | null; value: number | null; unit?: string }[];
}[];

/** Upgrade and holy fire lines. */
export function upgradeEffects(item: GearItem, gear: Gear, where?: { pocket?: number }): Conditions;
