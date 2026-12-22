// Types of the vendored bonuses.js (only what this app imports).
import type { Gear, GearItem } from './normalize.js';
import type { itemEffects } from './sources.js';

/** The conditions of the lines, as itemEffects() tells them. */
type Conditions = ReturnType<typeof itemEffects>;

export function artisanEffects(item: GearItem, gear: Gear, where?: { pocket?: number }): Conditions;

/** Upgrade and holy fire lines. */
export function upgradeEffects(item: GearItem, gear: Gear, where?: { pocket?: number }): Conditions;
