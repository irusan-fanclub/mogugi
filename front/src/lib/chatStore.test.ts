import { describe, it, expect, beforeEach } from 'vitest';
import type { eventGameMessage } from '@/protocols';
import { liveGameMessages, pushGameMessage, clearGameMessages, pruneGameMessagesBefore, mergeDay, localDate } from './chatStore';

const AT = Math.floor(new Date(2026, 11, 8, 12, 0, 0).getTime() / 1000);
function msg(atMs: number, message: string, id = '1'): eventGameMessage {
    return {
        EventId: 45, At: Math.floor(atMs / 1000), AtMs: atMs, Id: id, Opcode: '526C', Type: '*/1',
        From: 'a', SenderKind: 0, Message: message,
    } as unknown as eventGameMessage;
}

describe('chatStore', () => {
    beforeEach(() => clearGameMessages());

    it('push and clear', () => {
        pushGameMessage(msg(AT * 1000, 'x'));
        expect(liveGameMessages.value).toHaveLength(1);
        clearGameMessages();
        expect(liveGameMessages.value).toHaveLength(0);
    });

    it('prunes messages older than the new today', () => {
        pushGameMessage(msg(AT * 1000, 'old'));
        pushGameMessage(msg((AT + 86400) * 1000, 'new', '2'));
        pruneGameMessagesBefore('20261209');
        expect(liveGameMessages.value.map(e => e.Message)).toEqual(['new']);
    });

    it('localDate formats local YYYYMMDD', () => {
        expect(localDate(AT)).toBe('20261208');
    });

    it('mergeDay dedupes, drops other days and sorts by AtMs', () => {
        const base = AT * 1000;
        const dup = msg(base + 10, 'dup');
        const file = [msg(base, 'a'), dup];
        const other = msg(new Date(2026, 11, 9, 1).getTime(), 'tomorrow');
        const live = [msg(base + 20, 'b'), { ...dup }, other, msg(base + 5, 'c')];
        const out = mergeDay(file, live, '20261208');
        expect(out.map(e => e.Message)).toEqual(['a', 'c', 'dup', 'b']);
    });

    it('mergeDay is stable for equal AtMs', () => {
        const base = AT * 1000;
        const out = mergeDay([msg(base, 'a', '1'), msg(base, 'b', '2')], [msg(base, 'c', '3')], '20261208');
        expect(out.map(e => e.Message)).toEqual(['a', 'b', 'c']);
    });
});
