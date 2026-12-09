import { describe, it, expect } from 'vitest';
import { CHAT_KINDS, CHAT_GROUPS, classify, isKindVisible } from './chatKinds';
import type { eventGameMessage } from '../protocols';

function ev(opcode: string, type: string, sender: string, extra: Partial<eventGameMessage> = {}): eventGameMessage {
    return { EventId: 45, At: 1, AtMs: 1000, Id: '1', Opcode: opcode, Type: type, From: '', SenderKind: sender, Message: 'm', ...extra } as eventGameMessage;
}

describe('chat kinds', () => {
    it('has the 29 table rows and six groups', () => {
        expect(CHAT_KINDS).toHaveLength(29);
        expect(CHAT_GROUPS.map(g => g.label)).toEqual(['聊天', '廣播', '公告', '系統', '戰鬥', '其他']);
    });
    it('every supported kind is reachable from its own opcode/type/first sender', () => {
        for (const k of CHAT_KINDS) {
            if (k.unsupported || k.id === 'other.unknown') continue;
            const got = classify(ev(k.opcode!, k.type!, k.senders?.[0] ?? 'server'));
            expect(got.id).toBe(k.id);
        }
    });
    it('both 全服公告 copies are one kind', () => {
        expect(classify(ev('526C', '<ALL_CHANNELS>/8', 'server')).id).toBe('ann.server');
        expect(classify(ev('526D', '2', 'server')).id).toBe('ann.server');
    });
    it('defaults: only 全服公告 among announcements, no system kinds', () => {
        const on = (g: string) => CHAT_KINDS.filter(k => k.group === g && k.defaultVisible).map(k => k.id);
        expect(on('announce')).toEqual(['ann.server']);
        expect(on('system')).toEqual([]);
    });
    it('unsupported kinds never match', () => {
        expect(CHAT_KINDS.filter(k => k.unsupported).map(k => k.id)).toEqual(['chat.guild', 'chat.family']);
    });
    it('526D 1 and 3 depend on the sender', () => {
        expect(classify(ev('526D', '1', 'server')).id).toBe('ann.fieldBoss2');
        expect(classify(ev('526D', '1', 'self')).id).toBe('combat.mission');
        expect(classify(ev('526D', '1', 'player')).id).toBe('other.unknown');
        expect(classify(ev('526D', '3', 'server')).id).toBe('ann.region');
        expect(classify(ev('526D', '3', 'self')).id).toBe('combat.hint');
    });
    it('npc and player speech split on sender', () => {
        expect(classify(ev('526C', '*/-', 'npc')).id).toBe('chat.npc');
        expect(classify(ev('526C', '*/-', 'player')).id).toBe('chat.normal');
        expect(classify(ev('526C', '*/-', 'self')).id).toBe('chat.normal');
        expect(classify(ev('526C', '*/-', 'server')).id).toBe('other.unknown');
    });
    it('unknown types fall back', () => {
        expect(classify(ev('526C', '<FOO>/3', 'server')).id).toBe('other.unknown');
    });
    it('default visibility and overrides', () => {
        expect(isKindVisible('chat.npc', {})).toBe(false);
        expect(isKindVisible('chat.normal', {})).toBe(true);
        expect(isKindVisible('chat.npc', { 'chat.npc': true })).toBe(true);
        expect(isKindVisible('chat.normal', { 'chat.normal': false })).toBe(false);
        expect(isKindVisible('nope', {})).toBe(true);
    });
});
