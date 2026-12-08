// dropStats.ts — cross-run drop statistics for the 掉落 tab.
import type { BattleRow } from './battleFilter';

export interface DropFilter { dungeon?: string; boss?: string; source: 'party' | 'chest' | 'all'; since?: string }
export interface DropLine { itemClass: number; source: 'party' | 'chest'; occurrences: number; perRun: number; mine: number }
export interface DropStats { runs: number; runsWithParty: number; chestsSeen: number; lines: DropLine[] }

export function aggregateDrops(rows: BattleRow[], f: DropFilter): DropStats {
    const kept = rows.filter(r =>
        (!f.dungeon || r.code === f.dungeon) &&
        (!f.boss || r.bossName === f.boss) &&
        (!f.since || r.startedAtLocal >= f.since));
    const party = new Map<number, DropLine>();
    const chest = new Map<number, DropLine>();
    const line = (m: Map<number, DropLine>, itemClass: number, source: DropLine['source']) => {
        let l = m.get(itemClass);
        if (!l) m.set(itemClass, l = { itemClass, source, occurrences: 0, perRun: 0, mine: 0 });
        return l;
    };
    // Only a run's last fight carries rewards; reward-less rows are old or non-final stages.
    let runs = 0, runsWithParty = 0, chestsSeen = 0;
    for (const r of kept) {
        if (r.rewards?.PartyChest || r.rewards?.Chests?.length) runs++;
        const pc = r.rewards?.PartyChest;
        if (pc) {
            runsWithParty++;
            for (const it of pc.Items ?? []) {
                const l = line(party, it.ItemClass, 'party');
                l.occurrences += it.Count;
                if (it.Winner === r.player) l.mine += it.Count;
            }
        }
        for (const c of r.rewards?.Chests ?? []) {
            chestsSeen++;
            // A chest counts once per item class even if it holds several stacks.
            for (const cls of new Set((c.Items ?? []).map(i => i.ItemClass))) {
                const l = line(chest, cls, 'chest');
                l.occurrences++;
                if (c.OwnerName === r.player) l.mine++;
            }
        }
    }
    const order = (m: Map<number, DropLine>) => [...m.values()]
        .map(l => ({ ...l, perRun: runs ? l.occurrences / runs : 0 }))
        .sort((a, b) => b.occurrences - a.occurrences);
    const lines = [
        ...(f.source === 'chest' ? [] : order(party)),
        ...(f.source === 'party' ? [] : order(chest)),
    ];
    return { runs, runsWithParty, chestsSeen, lines };
}
