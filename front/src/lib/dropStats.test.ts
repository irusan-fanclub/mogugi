import { describe, it, expect } from 'vitest';
import type { BattleRow } from './battleFilter';
import { aggregateDrops } from './dropStats';

const row = (key: string, over: Partial<BattleRow>): BattleRow => ({
    key, file: key, code: 'NTD', tier: '', player: '我', startedAtLocal: '2026-12-01T10:00:00+08:00',
    sizeBytes: 1, sortTime: 0, bossName: 'B', ...over,
});

const ROWS: BattleRow[] = [
    row('a', {
        rewards: {
            PartyChest: { Members: ['1'], Items: [{ ItemClass: 1, Count: 2, Winner: '我' }, { ItemClass: 2, Count: 1, Winner: '友' }] },
            Chests: [
                { Owner: '1', OwnerName: '我', Items: [{ ItemClass: 10, Count: 1 }, { ItemClass: 11, Count: 5 }] },
                { Owner: '2', OwnerName: '友', Items: [{ ItemClass: 10, Count: 1 }] },
            ],
        },
    }),
    row('b', {
        startedAtLocal: '2026-12-05T10:00:00+08:00',
        rewards: {
            PartyChest: { Members: ['1'], Items: [{ ItemClass: 1, Count: 1, Winner: '友' }] },
            Chests: [{ Owner: '1', OwnerName: '我', Items: [{ ItemClass: 10, Count: 1 }] }],
        },
    }),
    row('old', { startedAtLocal: '2026-11-01T10:00:00+08:00' }),
];

describe('aggregateDrops', () => {
    it('counts runs, party runs and chests', () => {
        const s = aggregateDrops(ROWS, { source: 'all' });
        expect([s.runs, s.runsWithParty, s.chestsSeen]).toEqual([2, 2, 3]);
    });

    it('aggregates lines, party first then occurrences desc', () => {
        const s = aggregateDrops(ROWS, { source: 'all' });
        expect(s.lines.map(l => [l.source, l.itemClass])).toEqual([
            ['party', 1], ['party', 2], ['chest', 10], ['chest', 11],
        ]);
        const p1 = s.lines[0];
        expect(p1.occurrences).toBe(3);
        expect(p1.mine).toBe(2);
        expect(p1.perRun).toBeCloseTo(1.5);
        const c10 = s.lines[2];
        expect([c10.occurrences, c10.mine]).toEqual([3, 2]);
        expect(c10.perRun).toBeCloseTo(1.5);
        expect(s.lines[3].occurrences).toBe(1);
    });

    it('filters by source', () => {
        expect(aggregateDrops(ROWS, { source: 'party' }).lines.every(l => l.source === 'party')).toBe(true);
        expect(aggregateDrops(ROWS, { source: 'chest' }).lines.every(l => l.source === 'chest')).toBe(true);
    });

    it('since drops older rows', () => {
        const s = aggregateDrops(ROWS, { source: 'all', since: '2026-12-01T00:00:00+08:00' });
        expect(s.runs).toBe(2);
        expect(aggregateDrops(ROWS, { source: 'all', since: '2026-12-03T00:00:00+08:00' }).runs).toBe(1);
    });

    it('filters by dungeon and boss and tolerates null items', () => {
        const odd = row('x', {
            code: 'other', bossName: 'Z',
            rewards: { PartyChest: { Members: [], Items: null as never }, Chests: [{ Owner: '1', OwnerName: '我', Items: null as never }] },
        });
        const all = [...ROWS, odd];
        expect(aggregateDrops(all, { source: 'all', dungeon: 'NTD' }).runs).toBe(2);
        expect(aggregateDrops(all, { source: 'all', boss: 'Z' }).runs).toBe(1);
        expect(aggregateDrops(all, { source: 'all', boss: 'Z' }).lines).toEqual([]);
    });

    it('counts a multi-stage record once and skips reward-less rows', () => {
        const stage1 = row('s1', { bossName: 'S1' });
        const stage2 = row('s2', {
            bossName: 'S2',
            rewards: { PartyChest: { Members: ['1'], Items: [{ ItemClass: 1, Count: 1, Winner: '我' }] }, Chests: [] },
        });
        const s = aggregateDrops([stage1, stage2, row('legacy', {})], { source: 'all' });
        expect(s.runs).toBe(1);
        expect(s.lines[0].perRun).toBe(1);
    });

    it('gives each enchant scroll its own line', () => {
        const r = row('s', { rewards: { Chests: [
            { Owner: '1', OwnerName: '我', Items: [{ ItemClass: 62059, Count: 1, Enchant: 31523 }, { ItemClass: 62059, Count: 1, Enchant: 20850 }] },
            { Owner: '2', OwnerName: '友', Items: [{ ItemClass: 62059, Count: 1, Enchant: 31523 }] },
        ] } });
        const lines = aggregateDrops([r], { source: 'all' }).lines.map(l => [l.enchant, l.occurrences, l.mine]);
        expect(lines).toEqual([[31523, 2, 1], [20850, 1, 1]]);
    });
    it('perRun is 0 with no runs', () => {
        expect(aggregateDrops([], { source: 'all' })).toEqual({ runs: 0, runsWithParty: 0, chestsSeen: 0, lines: [] });
    });
});
