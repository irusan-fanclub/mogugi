// Types of the vendored final-damage.js.
import type { GearItem } from './normalize.js';

export interface FinalDamage { name: string; percent: number }

/** 達可達的強力威光; percent is its bonus. */
export const DAGDA: { id: number; name: string; percent: number };
export const ARTISAN: string;

/** The timed artisan bonus of a weapon; until is Taiwan time, active is null when capturedAt cannot be read. */
export function artisanDamage(item: GearItem | undefined, capturedAt: string | undefined):
    { percent: number; until: string; active: boolean | null } | null;

/** "×1.0923" for all of them together. */
export function finalTotalText(list: FinalDamage[]): string;
