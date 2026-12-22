// Types of the vendored data.js.
import type { GearStatKey } from '@/lib/gearStats';
import type { Effect } from './sources.js';

/** A table row. A NULL column must be left out, not set to null. */
export type Row = Record<string, any>;
type ById = Record<string, Row | undefined>;
/** A parsed effect of a table text: a stat, or the text when no column fits. */
export type TextEffect = Effect | { raw: string };

export const TABLES: string[];

export interface GearData {
    names: Record<number, string | undefined>;
    farm: {
        facilities: Record<number, number | undefined>;
        items: Record<number, TextEffect[] | undefined>;
        /** Which models compete, by kit item. */
        kinds: Record<number, 'ordinary' | 'special' | 'actor' | 'doll' | 'goddess' | undefined>;
        /** Pet houses by facility, one entry per slot. */
        pets: Record<number, { itemId: number | null; name: string | null; slots: { text: string; effects: TextEffect[] }[] } | undefined>;
        sets: { id: number; name: string; facilities: number[]; steps: { count: number; effects: TextEffect[] }[] }[];
    };
    talentTitle: Record<number, { talent: number; level: number } | undefined>;
    titles: ById;
    optionsets: ById;
    metalware: ById;
    conditions: ById;
    skills: ById;
    talents: ById;
    arcana: ById;
    echo: ById;
    ergText: ById;
    oghamScript: ById;
    oghamAbility: ById;
    setElements: ById;
    oghamCombos: Row[];
    itemSets: Map<number, Row[]>;
    step(code: string): Row | null;
    stepOfStat(stat: GearStatKey | undefined): Row | null;
    talentBonus(talent: number, level: number, race: string | null): TextEffect[];
    grandmasterBonus(talent: number | undefined): TextEffect[];
    arcanaLevel(exp: number | undefined): number | null;
    awakeningLevel(exp: number | undefined): number | null;
    awakeningBonus(classId: number, level: number | null): Row | null;
    arcanaBonus(classId: number, level: number | null, race: string | null): Row | null;
    arcanaSync(classId: number | undefined, level: number | undefined): Row | null;
    rank(skillId: number | string, level: number, race: string | null): Row | null;
    erg(of: { dark: boolean; type: number; level: number; weaponSet: number }): Row | null;
    ego(type: number, localId: number): { name: string; description?: string; max?: number; perLevel: number | null } | null;
}

/** tables: { [name]: rows }. A missing table makes its lookups find nothing. */
export function buildGearData(tables: Record<string, Row[]>): GearData;

/** Reads every table of TABLES; the ones that reject are listed in failed. */
export function loadGearData(table: (name: string) => Promise<Row[]>): Promise<{ data: GearData; failed: string[] }>;
