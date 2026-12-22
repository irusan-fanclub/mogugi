// The magic circle sets as the equipment tab shows them. The choice of the set is the calculator's.
import type { ownerMagicCircles } from '@/protocols';
import { arcanaOf } from '@/vendor/gear/arcana/index.js';
import { pickCircles, type CircleCell } from '@/vendor/gear/circles.js';
import type { GearData } from '@/vendor/gear/data.js';
import { normalizeGear } from '@/vendor/gear/normalize.js';
import { gearMagicCircles } from './gearCode';

export interface CircleSet {
    /** Counted from 1, as in the game. */
    no: number;
    chosen: boolean;
    cells: CircleCell[];
}

export interface CircleInfo {
    /** Login time, to the minute. */
    at: string;
    /** Sets with at least one circle, the chosen one first. */
    sets: CircleSet[];
    /** Why no set was chosen; empty when one was, or when there is none to choose from. */
    unchosen: string;
}

/** Null when the sets were not read. */
export function circleInfo(circles: ownerMagicCircles | null, classId: number, data: GearData): CircleInfo | null {
    if (!circles) return null;
    const sent = gearMagicCircles(circles);
    const arcana = arcanaOf(classId);
    // Without a definition nothing can be chosen, but the sets still have their texts.
    const picked = pickCircles(normalizeGear({ magicCircles: sent }), data, arcana.circles ? arcana : { ...arcana, rates: [], circles: {} });
    if (!picked) return null;
    const sets = picked.sets
        .map((s, i) => ({ no: i + 1, chosen: i === picked.chosen, cells: s.cells.filter(c => c !== null) }))
        .filter(s => s.cells.length)
        .sort((a, b) => Number(b.chosen) - Number(a.chosen));
    let unchosen = '';
    if (sets.length && picked.chosen === null) {
        if (!arcana.circles) unchosen = '目前的秘法無法自動選組';
        else unchosen = picked.missing.length ? '有讀不到的魔法陣，無法自動選組' : '沒有和目前秘法相關的組合';
    }
    return { at: sent.setsAt.slice(0, 16).replace('T', ' '), sets, unchosen };
}
