// Types of the vendored stardust.js.
import type { GearData } from './data.js';

/** The effects with a switch. */
export const SWITCHED: number[];

/** DamageRate of the grade. */
export function gradeDamage(grade: number): number;

/** The effects that are open; text is null when an effect does nothing or is not known. */
export function supportList(stardust: { levels?: number[] }, data: GearData): { id: number; name: string; level: number; text: string | null }[];
