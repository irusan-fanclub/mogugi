import { describe, it, expect, vi } from 'vitest';
import { dispatchEvents, type EventSink } from './eventDispatch';
import * as protocols from '@/protocols';

function sink() {
    return {
        messageBox: vi.fn(), ownerName: vi.fn(), captureStatus: vi.fn(), ownerEquipment: vi.fn(), ownerExtraSets: vi.fn(), ownerReads: vi.fn(),
        ownerStats: vi.fn(), ownerProfile: vi.fn(), ownerFarm: vi.fn(), ownerConditions: vi.fn(), tuairim: vi.fn(), sessionReset: vi.fn(), configChanged: vi.fn(), sourceChanged: vi.fn(), clearData: vi.fn(), battle: vi.fn(),
        historyEvicted: vi.fn(), battleBoundary: vi.fn(), zone: vi.fn(), gameMessage: vi.fn(),
        chestOpened: vi.fn(), partyChest: vi.fn(), party: vi.fn(),
    } satisfies EventSink;
}

describe('dispatchEvents', () => {
    it('routes zone events to the zone handler', () => {
        const s = sink();
        dispatchEvents([{ EventId: protocols.eventIdZone, At: 1, Id: '0', InDungeon: true } as protocols.eventZone], s);
        expect(s.zone).toHaveBeenCalledWith(true, 1);
        expect(s.battle).not.toHaveBeenCalled();
    });

    it('handles runtime events and ignores unknown negative ids', () => {
        const s = sink();
        const dmg = { EventId: 3, At: 1, Id: '1', TargetId: '2', SkillId: 1, Damage: 5, IsCritical: false, IsDelayed: false };
        const batch = [
            { EventId: protocols.eventIdConfigChanged, At: 1, Id: '0', Config: { dpsDisplay: 'web' } },
            { EventId: -99, At: 1, Id: '0' },
            { EventId: protocols.eventIdMessageBox, At: 1, Id: '0', Message: 'hi' },
            { EventId: protocols.eventIdSessionReset, At: 1, Id: '0', Reason: 'channel_switch' },
            dmg,
        ] as protocols.eventBase[];
        expect(() => dispatchEvents(batch, s)).not.toThrow();
        expect(s.configChanged).toHaveBeenCalledWith({ dpsDisplay: 'web' });
        expect(s.messageBox).toHaveBeenCalledWith('hi');
        expect(s.sessionReset).toHaveBeenCalledWith('channel_switch');
        expect(s.battle).toHaveBeenCalledTimes(1);
        expect(s.battle).toHaveBeenCalledWith(dmg);
    });

    it('routes the owner profile to its sink only', () => {
        const s = sink();
        const profile = { titles: { titleId: 1, optionTitleId: 2 }, talent: null, multiClass: null };
        dispatchEvents([{ EventId: protocols.eventIdOwnerProfile, At: 1, Id: '7', Profile: profile } as protocols.eventBase], s);
        expect(s.ownerProfile).toHaveBeenCalledWith(profile);
        expect(s.battle).not.toHaveBeenCalled();
    });

    it('passes worn items and totems to the equipment sink', () => {
        const s = sink();
        const items = [{ pocket: 14, eid: '1', item: {} }];
        const totems = [{ pocket: 115, eid: '2', item: {} }];
        dispatchEvents([{ EventId: protocols.eventIdOwnerEquipment, At: 1, Id: '7', Items: items, Totems: totems } as unknown as protocols.eventBase], s);
        expect(s.ownerEquipment).toHaveBeenCalledWith(items, totems, null);
        expect(s.battle).not.toHaveBeenCalled();
    });

    it('passes the magic circles to the equipment sink', () => {
        const s = sink();
        const MagicCircles = { at: 5, sets: [[{ ability: 274, level: 10 }, null, null]] };
        dispatchEvents([{ EventId: protocols.eventIdOwnerEquipment, At: 1, Id: '7', Items: [], Totems: [], MagicCircles } as unknown as protocols.eventBase], s);
        expect(s.ownerEquipment).toHaveBeenCalledWith([], [], MagicCircles);
        dispatchEvents([{ EventId: protocols.eventIdOwnerExtraSets, At: 1, Id: '7', Active: 3, Sets: [] } as unknown as protocols.eventBase], s);
        expect(s.ownerExtraSets).toHaveBeenCalledWith({ active: 3, sets: [] });
        dispatchEvents([{ EventId: protocols.eventIdOwnerExtraSets, At: 1, Id: '7', Active: 3, OwnTitles: { titleId: 1, optionTitleId: 0 }, Sets: [] } as unknown as protocols.eventBase], s);
        expect(s.ownerExtraSets).toHaveBeenLastCalledWith({ active: 3, ownTitles: { titleId: 1, optionTitleId: 0 }, sets: [] });
        dispatchEvents([{ EventId: protocols.eventIdOwnerReads, At: 1, Id: '7', Replay: false, Character: { at: 5 }, ExtraSets: null, Ticks: null, Circles: { at: 6, failed: true }, Farm: null } as unknown as protocols.eventBase], s);
        expect(s.ownerReads).toHaveBeenCalledWith({ replay: false, character: { at: 5 }, extraSets: null, ticks: null, circles: { at: 6, failed: true }, farm: null });
    });

    it('keeps a missing or null totem list unread', () => {
        for (const extra of [{}, { Totems: null }]) {
            const s = sink();
            dispatchEvents([{ EventId: protocols.eventIdOwnerEquipment, At: 1, Id: '7', Items: [], ...extra } as unknown as protocols.eventBase], s);
            expect(s.ownerEquipment).toHaveBeenCalledWith([], null, null);
        }
    });

    it('routes the farm record to its sink only', () => {
        const s = sink();
        dispatchEvents([{ EventId: protocols.eventIdOwnerFarm, At: 9, Id: '7', Recorded: true, Count: 44, RecordedAt: 5, Items: [{ facilityId: 57, metadata: 'EST:1:5;' }] } as protocols.eventBase], s);
        expect(s.ownerFarm).toHaveBeenCalledWith({ recorded: true, count: 44, at: 5, items: [{ facilityId: 57, metadata: 'EST:1:5;' }] });
        expect(s.battle).not.toHaveBeenCalled();
    });

    it('treats a null farm item list as empty', () => {
        const s = sink();
        dispatchEvents([{ EventId: protocols.eventIdOwnerFarm, At: 9, Id: '7', Recorded: false, Count: 0, RecordedAt: 0, Items: null } as unknown as protocols.eventBase], s);
        expect(s.ownerFarm).toHaveBeenCalledWith({ recorded: false, count: 0, at: 0, items: [] });
    });

    it('routes the conditions, and an unread list as null', () => {
        const s = sink();
        const event = (conditions: unknown) => ({ EventId: protocols.eventIdOwnerConditions, At: 1, Id: '7', conditions } as protocols.eventBase);
        dispatchEvents([event([{ id: 7, params: '' }]), event(null)], s);
        expect(s.ownerConditions.mock.calls).toEqual([[[{ id: 7, params: '' }]], [null]]);
        expect(s.battle).not.toHaveBeenCalled();
    });

    it('routes the 信念值 gauge to its sink only', () => {
        const s = sink();
        dispatchEvents([{ EventId: protocols.eventIdTuairim, At: 5, Id: '7', Value: 42.5, Max: 100 } as protocols.eventBase], s);
        expect(s.tuairim).toHaveBeenCalledWith({ value: 42.5, max: 100, at: 5 });
        expect(s.battle).not.toHaveBeenCalled();
    });

    it('owner character updates the name and still reaches the actor manager', () => {
        const s = sink();
        dispatchEvents([{ EventId: protocols.eventIdOwnerCharacter, At: 1, Id: '7', Name: 'x' } as protocols.eventBase], s);
        expect(s.ownerName).toHaveBeenCalledWith('x');
        expect(s.battle).toHaveBeenCalledTimes(1);
    });

    it('routes the party roster to its sink and on to the actor manager', () => {
        const s = sink();
        const ev = { EventId: protocols.eventIdParty, At: 1, Id: 'me', Members: [{ Id: '1', Name: 'A' }] } as protocols.eventBase;
        dispatchEvents([ev], s);
        expect(s.party).toHaveBeenCalledWith([{ Id: '1', Name: 'A' }]);
        expect(s.battle).toHaveBeenCalledWith(ev);
    });

    it('treats a null member list as an empty roster', () => {
        const s = sink();
        dispatchEvents([{ EventId: protocols.eventIdParty, At: 1, Id: 'me', Members: null } as unknown as protocols.eventBase], s);
        expect(s.party).toHaveBeenCalledWith([]);
    });

    it('routes SourceChanged to the banner state and keeps it out of battle data', () => {
        const s = sink();
        const st = { Mode: 'replay', File: 'a.pcapng', Done: 5, Total: 10, Finished: false, Err: '', Notice: '' };
        dispatchEvents([{ EventId: protocols.eventIdSourceChanged, At: 1, Id: '0', ...st } as protocols.eventBase], s);
        expect(s.sourceChanged).toHaveBeenCalledWith(st);
        expect(s.battle).not.toHaveBeenCalled();
    });

    it('forwards ClientVersion from the source event', () => {
        const s = sink();
        const st = { Mode: 'live', File: '', Done: 0, Total: 0, Finished: false, Err: '', Notice: '', ClientVersion: 'tw169' };
        dispatchEvents([{ EventId: protocols.eventIdSourceChanged, At: 1, Id: '0', ...st } as protocols.eventBase], s);
        expect(s.sourceChanged).toHaveBeenCalledWith(st);
    });

    it('clears on entering and leaving replay, not on channel switches', () => {
        for (const [reason, clears] of [['replay', 1], ['live', 1], ['channel_switch', 0]] as const) {
            const s = sink();
            dispatchEvents([{ EventId: protocols.eventIdSessionReset, At: 1, Id: '0', Reason: reason } as protocols.eventBase], s);
            expect(s.clearData).toHaveBeenCalledTimes(clears);
        }
    });
});

describe('dispatchEvents history markers', () => {
    it('routes id -5 to historyEvicted and -6 to battleBoundary, neither reaching battle data', () => {
        const s = sink();
        dispatchEvents([
            { EventId: protocols.eventIdHistoryEvicted, At: 123, Id: '0', Present: ['1'] } as protocols.eventHistoryEvicted,
            { EventId: protocols.eventIdBattleBoundary, At: 456, Id: '0', Present: ['2'] } as protocols.eventBattleBoundary,
        ] as protocols.eventBase[], s);
        expect(s.historyEvicted).toHaveBeenCalledWith(123, ['1']);
        expect(s.battleBoundary).toHaveBeenCalledWith(456, ['2']);
        expect(s.battle).not.toHaveBeenCalled();
    });

    it('routes game messages to gameMessage and never to battle', () => {
        const s = sink();
        const e = { EventId: protocols.eventIdGameMessage, At: 1, Id: '1', Message: 'hi' } as protocols.eventBase;
        dispatchEvents([e], s);
        expect(s.gameMessage).toHaveBeenCalledWith(e);
        expect(s.battle).not.toHaveBeenCalled();
    });
    it('routes chest events to the store hooks and on to battle', () => {
        const s = sink();
        const c = { EventId: 43, Id: 'a', At: 1, Items: [] } as unknown as protocols.eventBase;
        const pc = { EventId: 44, Id: 'a', At: 1, Members: [], Items: [], Done: false } as unknown as protocols.eventBase;
        dispatchEvents([c, pc], s);
        expect(s.chestOpened).toHaveBeenCalledWith(c);
        expect(s.partyChest).toHaveBeenCalledWith(pc);
        expect(s.battle).toHaveBeenCalledTimes(2);
    });
});
