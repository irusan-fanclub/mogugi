// dropStats.ts — cross-run drop statistics for the 掉落 tab.
import type { BattleRow } from './battleFilter';

export interface DropFilter { dungeon?: string; boss?: string; source: 'party' | 'chest' | 'all'; since?: string }
// enchant: set on an enchant scroll line; each enchant gets its own line.
export interface DropLine { itemClass: number; enchant?: number; source: 'party' | 'chest'; occurrences: number; perRun: number; mine: number }
export interface DropStats { runs: number; runsWithParty: number; chestsSeen: number; lines: DropLine[] }

export function aggregateDrops(rows: BattleRow[], f: DropFilter): DropStats {
    const kept = rows.filter(r =>
        (!f.dungeon || r.code === f.dungeon) &&
        (!f.boss || r.bossName === f.boss) &&
        (!f.since || r.startedAtLocal >= f.since));
    const party = new Map<string, DropLine>();
    const chest = new Map<string, DropLine>();
    const line = (m: Map<string, DropLine>, itemClass: number, enchant: number | undefined, source: DropLine['source']) => {
        const k = `${itemClass}:${enchant ?? 0}`;
        let l = m.get(k);
        if (!l) m.set(k, l = { itemClass, ...(enchant ? { enchant } : {}), source, occurrences: 0, perRun: 0, mine: 0 });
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
                const l = line(party, it.ItemClass, undefined, 'party');
                l.occurrences += it.Count;
                if (it.Winner === r.player) l.mine += it.Count;
            }
        }
        for (const c of r.rewards?.Chests ?? []) {
            chestsSeen++;
            // A chest counts once per item (class + enchant) even if it holds several stacks.
            const seen = new Map((c.Items ?? []).map(i => [`${i.ItemClass}:${i.Enchant ?? 0}`, i]));
            for (const it of seen.values()) {
                const l = line(chest, it.ItemClass, it.Enchant, 'chest');
                l.occurrences++;
                if (c.OwnerName === r.player) l.mine++;
            }
        }
    }
    const order = (m: Map<string, DropLine>) => [...m.values()]
        .map(l => ({ ...l, perRun: runs ? l.occurrences / runs : 0 }))
        .sort((a, b) => b.occurrences - a.occurrences);
    const lines = [
        ...(f.source === 'chest' ? [] : order(party)),
        ...(f.source === 'party' ? [] : order(chest)),
    ];
    return { runs, runsWithParty, chestsSeen, lines };
}
