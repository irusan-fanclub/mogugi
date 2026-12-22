// Types of the vendored info.js (only what this app imports, plus the shape of a total).
import type { GearStatKey } from '@/lib/gearStats';
import type { Gear } from './normalize.js';

export const STATS: { key: GearStatKey; label: string; unit: '' | '%' }[];

/** The value as the game window shows it: whole, except the damage percentages (balance is whole). */
export function displayed(key: GearStatKey, value: number): number;

/** The eweca bonus; life, mana and stamina are estimated from strength. null = not read. */
export function ewecaPart(gear: Gear): Record<'str' | 'int' | 'dex' | 'will' | 'luck' | 'life' | 'mana' | 'stamina', number | null>;

/** value null = unknown. */
export interface StatTotal {
    value: number | null;
    /** The character base, for the columns the server sends one. */
    base?: number | null;
    sourcesOnly?: true;
    /** What the game adds that the calculator cannot. */
    partial?: string;
    /** An uncapped value that may be over a cap the code does not tell. */
    capUnknown?: true;
}
