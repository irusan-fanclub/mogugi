import { describe, it, expect } from 'vitest';
import { buildRows, displayText, displayName, rowVisible, badgeLabel, badgeWidth } from './chatDisplay';
import { kindById } from './chatKinds';
import type { eventGameMessage } from '../protocols';

function ev(opcode: string, type: string, sender: string, extra: Partial<eventGameMessage> = {}): eventGameMessage {
    return { EventId: 45, At: 1, AtMs: 1000, Id: '1', Opcode: opcode, Type: type, From: '', SenderKind: sender, Message: 'm', ...extra } as eventGameMessage;
}
const a = (at: number, msg = 'x') => ev('526C', '<ALL_CHANNELS>/8', 'server', { AtMs: at, Message: msg });
const b = (at: number, msg = 'x') => ev('526D', '2', 'server', { AtMs: at, Message: msg });

describe('buildRows', () => {
    it('merges duplicate announcements within 1000 ms', () => {
        const rows = buildRows([a(1000), b(2000)]);
        expect(rows).toHaveLength(1);
        expect(rows[0].kind.id).toBe('ann.server1');
        expect(rows[0].alsoKinds).toEqual(['ann.server2']);
        expect(rows[0].index).toBe(0);
    });
    it('merges when 526D comes first and keeps the earlier index', () => {
        const rows = buildRows([b(1000), a(1500)]);
        expect(rows).toHaveLength(1);
        expect(rows[0].kind.id).toBe('ann.server1');
        expect(rows[0].index).toBe(0);
    });
    it('does not merge at 1001 ms or with different text', () => {
        expect(buildRows([a(1000), b(2001)])).toHaveLength(2);
        expect(buildRows([a(1000, 'p'), b(1100, 'q')])).toHaveLength(2);
    });
    it('lone 526D is server2', () => {
        const rows = buildRows([b(1000)]);
        expect(rows[0].kind.id).toBe('ann.server2');
        expect(rows[0].alsoKinds).toEqual([]);
    });
    it('a merged row is visible when only its second kind is', () => {
        const row = buildRows([a(1000), b(1000)])[0];
        expect(rowVisible(row, { 'ann.server1': false })).toBe(true);
        expect(rowVisible(row, { 'ann.server1': false, 'ann.server2': false })).toBe(false);
    });
});

describe('display', () => {
    it('strips npcvoice and broadcast prefix, keeps channel and party markers', () => {
        const row = buildRows([ev('526C', '<ALL_CHANNELS>/11', 'server', { From: '小明', Message: '小明 : hi <npcvoice id="1"/>#[CHANNEL4] [1/8名]' })])[0];
        expect(displayText(row)).toBe('hi #[CHANNEL4] [1/8名]');
    });
    it('leaves other kinds prefix alone', () => {
        const row = buildRows([ev('526C', '*/-', 'player', { From: 'A', Message: 'A : x' })])[0];
        expect(displayText(row)).toBe('A : x');
    });
    it('names', () => {
        const party = buildRows([ev('8EA8', '-', 'player', { Id: '1234567890', From: '' })])[0];
        expect(displayName(party)).toBe('隊員（7890）');
        const named = buildRows([ev('8EA8', '-', 'player', { From: 'Bob' })])[0];
        expect(displayName(named)).toBe('Bob');
        const self = buildRows([ev('5276', '-', 'self', { From: 'Me' })])[0];
        expect(displayName(self)).toBe('你');
        const other = buildRows([ev('5276', '-', 'player', { From: 'Zed' })])[0];
        expect(displayName(other)).toBe('Zed');
    });
});

describe('badgeLabel', () => {
    it('drops the trailing variant number', () => {
        expect(badgeLabel(kindById('ann.server1')!)).toBe('全服公告');
        expect(badgeLabel(kindById('ann.server2')!)).toBe('全服公告');
        expect(badgeLabel(kindById('chat.npc')!)).toBe('NPC與怪物');
    });

    it('badge width follows the longest label among the given kinds', () => {
        const w = (ids: string[]) => badgeWidth(ids.map(id => kindById(id)!));
        expect(w(['chat.party'])).toBe('calc(2em + 12px)');
        expect(w(['chat.party', 'chat.npc'])).toBe('calc(6em + 12px)');
        expect(w(['chat.npc'])).not.toBe(w(['chat.party']));
    });
});
