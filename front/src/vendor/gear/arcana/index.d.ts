// Types of the vendored arcana definitions (only what this app reads).
import type { GearStatKey } from '@/lib/gearStats';

export interface Arcana {
    /** The main stats, shown first. */
    headline: GearStatKey[];
    /** Stats of no use to the arcana, folded away. */
    others: GearStatKey[];
    /** Skill rates, or null. */
    rates: { skill: number }[] | null;
    /** The skill variable a magic circle raises, by field, or null. */
    circles: Record<string, string> | null;
}

/** An id without a definition (0 = none) gives the defaults. */
export function arcanaOf(id: number | undefined): Arcana;
