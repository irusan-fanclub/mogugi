import { describe, it, expect, vi, beforeEach } from 'vitest';

const sockets: any[] = [];
vi.mock('@/lib/socketClient', () => ({
    SocketClient: class {
        onConnect?: (c: boolean) => void;
        onEvent?: (e: any[]) => void;
        connect = vi.fn();
        constructor(public url: string) { sockets.push(this); }
    },
}));

import { createBackendSession, loadJsonData } from '@/lib/backendSession';
import {
    appEvent, actorManager, dcManager, ownerConditions, ownerEquipment, ownerExtraSets, ownerFarm, ownerMagicCircles, ownerProfile, ownerReads, ownerStats, ownerTotems,
    setTimeRange, timeRangeMin, tuairim,
} from '@/store';
import { computeCCCoverage } from '@/lib/conditionCoverage';
import { chatEpoch, clearGameMessages, liveGameMessages } from '@/lib/chatStore';
import { liveRewards, resetRewards } from '@/lib/rewardsStore';

beforeEach(() => { sockets.length = 0; clearGameMessages(); });

describe('loadJsonData', () => {
    it('reads a last line without trailing newline', () => {
        const got: any[] = [];
        loadJsonData('{"EventId":1}\n{"EventId":2}', e => got.push(e.EventId));
        expect(got).toEqual([1, 2]);
    });

    it('skips blank and malformed lines', () => {
        const got: any[] = [];
        const err = vi.spyOn(console, 'error').mockImplementation(() => { });
        loadJsonData('{"EventId":1}\n\n  \nnot json\n{"EventId":3}\n', e => got.push(e.EventId));
        expect(got).toEqual([1, 3]);
        err.mockRestore();
    });
});

describe('loadText rewards', () => {
    it('feeds chest events of a loaded record into the rewards store', () => {
        resetRewards();
        const s = createBackendSession({ url: 'ws://x', history: false });
        const pc = { EventId: 44, Id: '1', At: 1, Members: ['1'], Items: [{ ItemClass: 5, Count: 1, Winner: '' }], Done: false };
        const c = { EventId: 43, Id: '1', At: 2, Items: [{ ItemClass: 6, Count: 1 }] };
        s.loadText([pc, c].map(e => JSON.stringify(e)).join('\n'));
        expect(liveRewards.value.parties[0].Items[0].ItemClass).toBe(5);
        expect(liveRewards.value.chests).toHaveLength(1);
        resetRewards();
    });
});

describe('createBackendSession', () => {
    const countClears = () => {
        const fn = vi.fn();
        appEvent.value.addEventListener('clear', fn);
        return { fn, off: () => appEvent.value.removeEventListener('clear', fn) };
    };

    it('history session clears data on every (re)connect', () => {
        const c = countClears();
        const s = createBackendSession({ url: 'ws://x/ws?history=1', history: true });
        s.connect();
        sockets[0].onConnect(true);
        sockets[0].onConnect(false);
        sockets[0].onConnect(true);
        expect(c.fn).toHaveBeenCalledTimes(2);
        c.off();

        const c2 = countClears();
        createBackendSession({ url: 'ws://x/ws', history: false });
        sockets[1].onConnect(true);
        sockets[1].onConnect(true);
        expect(c2.fn).toHaveBeenCalledTimes(0);
        c2.off();
    });

    it('keeps the totem list from the equipment event until a session reset', () => {
        createBackendSession({ url: 'u', history: false });
        const totem = { pocket: 115, eid: '2', item: {} };
        sockets[0].onEvent([{ EventId: 23, At: 1, Id: '7', Items: [], Totems: [totem], MagicCircles: { at: 1, sets: [] } }]);
        expect(ownerTotems.value).toEqual([totem]);
        expect(ownerMagicCircles.value).toEqual({ at: 1, sets: [] });
        sockets[0].onEvent([{ EventId: -10, At: 1, Id: '7', Active: -1, Sets: [] }]);
        expect(ownerExtraSets.value).toEqual({ active: -1, sets: [] });
        sockets[0].onEvent([{ EventId: -11, At: 1, Id: '7', Replay: false, Character: { at: 1 } }]);
        expect(ownerReads.value!.character).toEqual({ at: 1 });
        sockets[0].onEvent([{ EventId: -2, At: 2, Id: '0', Reason: 'channel_switch' }]);
        expect(ownerTotems.value).toBeNull();
        expect(ownerMagicCircles.value).toBeNull();
        expect(ownerExtraSets.value).toBeNull();
        expect(ownerReads.value).toBeNull();
    });

    describe('owner change', () => {
        const owner = (Name: string) => ({ EventId: 14, At: 1, Id: '7', Name });
        const item = { pocket: 8, eid: '1', item: {} };
        const state = (level: number) => [
            { EventId: 23, At: 1, Id: '7', Items: [item], Totems: [item] },
            { EventId: 24, At: 1, Id: '7', Panel: { level } },
            { EventId: 30, At: 1, Id: '7', Profile: { titles: null } },
            { EventId: -8, At: 1, Id: '7', Recorded: true, Count: 0, RecordedAt: level, Items: [] },
            { EventId: 31, At: 1, Id: '7', Value: level, Max: 100 },
            { EventId: -9, At: 1, Id: '7', conditions: [{ id: level, params: '' }] },
        ];
        const held = () => [
            ownerEquipment.value.length, ownerTotems.value?.length ?? null, ownerStats.value?.level ?? null,
            !!ownerProfile.value, ownerFarm.value?.at ?? null, tuairim.value?.value ?? null,
            ownerConditions.value?.[0]?.id ?? null,
        ];
        const start = () => {
            createBackendSession({ url: 'u', history: false });
            sockets[0].onEvent([owner('A'), ...state(1)]);
            return (events: any[]) => sockets[0].onEvent(events);
        };

        it('drops everything of the previous character', () => {
            const send = start();
            send([owner('B')]);
            expect(held()).toEqual([0, null, null, false, null, null, null]);
        });
        it('takes the data that follows the name', () => {
            const send = start();
            send([owner('B'), ...state(2)]);
            expect(held()).toEqual([1, 1, 2, true, 2, 2, 2]);
        });
        it('keeps everything when the same name is sent again', () => {
            const send = start();
            send([owner('A')]);
            expect(held()).toEqual([1, 1, 1, true, 1, 1, 1]);
        });
    });

    it('maps sessionReset reasons to notice text', () => {
        const s = createBackendSession({ url: 'u', history: false });
        const cases: [string, string][] = [
            ['channel_switch', '偵測到換線'],
            ['replay', '開始重播封包紀錄'],
            ['live', '已回到即時擷取'],
            ['whatever', '偵測到連線異常'],
        ];
        let lastId = -1;
        for (const [reason, text] of cases) {
            sockets[0].onEvent([{ EventId: -2, At: 0, Id: '0', Reason: reason }]);
            expect(s.notice.value?.text).toBe(text);
            expect(s.notice.value!.id).not.toBe(lastId);
            lastId = s.notice.value!.id;
        }
    });

    it('source and connected refs follow socket callbacks', () => {
        const s = createBackendSession({ url: 'u', history: false });
        expect(s.connected.value).toBe(false);
        sockets[0].onConnect(true);
        expect(s.connected.value).toBe(true);
        sockets[0].onConnect(false);
        expect(s.connected.value).toBe(false);

        const state = { Mode: 'replay', File: 'a', Done: 1, Total: 2, Finished: false, Err: '', Notice: '' };
        sockets[0].onEvent([{ EventId: -4, At: 0, Id: '0', ...state }]);
        expect(s.source.value).toBeTruthy();
    });

    it('inDungeon follows zone events and starts false', () => {
        const s = createBackendSession({ url: 'u', history: false });
        expect(s.inDungeon.value).toBe(false);
        sockets[0].onEvent([{ EventId: -7, At: 0, Id: '0', InDungeon: true }]);
        expect(s.inDungeon.value).toBe(true);
        sockets[0].onEvent([{ EventId: -7, At: 0, Id: '0', InDungeon: false }]);
        expect(s.inDungeon.value).toBe(false);
    });

    it('clearData drops a stale dungeon flag', () => {
        const s = createBackendSession({ url: 'u', history: false });
        sockets[0].onEvent([{ EventId: -7, At: 0, Id: '0', InDungeon: true }]);
        expect(s.inDungeon.value).toBe(true);
        s.clearData();
        expect(s.inDungeon.value).toBe(false);
    });

    it('onSourceReset fires when the source changes, not on a reconnect or progress', () => {
        const fn = vi.fn();
        createBackendSession({ url: 'u', history: true, onSourceReset: fn });
        const src = (Mode: string, File: string, Done = 0) =>
            sockets[0].onEvent([{ EventId: -4, At: 0, Id: '0', Mode, File, Done, Total: 9, Finished: false, Err: '', Notice: '' }]);
        sockets[0].onConnect(true);
        src('live', '');
        expect(fn).toHaveBeenCalledTimes(0);
        sockets[0].onEvent([{ EventId: -2, At: 0, Id: '0', Reason: 'replay' }]);
        expect(fn).toHaveBeenCalledTimes(1);
        src('replay', 'a.pcapng');
        src('replay', 'a.pcapng', 5);
        sockets[0].onConnect(false);
        sockets[0].onConnect(true);
        src('replay', 'a.pcapng', 6);
        expect(fn).toHaveBeenCalledTimes(2);
        // Switched while disconnected: only the lead source event tells.
        sockets[0].onConnect(false);
        sockets[0].onConnect(true);
        src('live', '');
        expect(fn).toHaveBeenCalledTimes(3);
        sockets[0].onEvent([{ EventId: -2, At: 0, Id: '0', Reason: 'channel_switch' }]);
        expect(fn).toHaveBeenCalledTimes(3);
    });

    it('historyEvicted evicts and clears a time range reaching into dropped history', () => {
        createBackendSession({ url: 'u', history: false });
        const a = vi.spyOn(actorManager.value, 'evictBefore');
        const d = vi.spyOn(dcManager.value, 'evictBefore');
        setTimeRange(50, 200);
        sockets[0].onEvent([{ EventId: -5, At: 100, Id: '0', Present: ['7'] } as never]);
        expect(a).toHaveBeenCalledWith(100, ['7']);
        expect(d).toHaveBeenCalledWith(100);
        expect(timeRangeMin.value).toBeNull();
        setTimeRange(150, 200);
        sockets[0].onEvent([{ EventId: -5, At: 100, Id: '0' }]);
        expect(timeRangeMin.value).toBe(150);
        a.mockRestore(); d.mockRestore();
    });

    it('ignores historyEvicted while a battle record is loaded, until cleared', async () => {
        const s = createBackendSession({ url: 'u', history: false });
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => '' })));
        const a = vi.spyOn(actorManager.value, 'evictBefore');
        await s.loadBattleRecord('x.ndjson');
        setTimeRange(50, 200);
        sockets[0].onEvent([{ EventId: -5, At: 100, Id: '0' }]);
        expect(a).not.toHaveBeenCalled();
        expect(timeRangeMin.value).toBe(50);
        s.clearData();
        sockets[0].onEvent([{ EventId: -5, At: 100, Id: '0' }]);
        expect(a).toHaveBeenCalledWith(100, undefined);
        a.mockRestore();
        vi.unstubAllGlobals();
    });

    it('a loaded record replaces, not extends, the condition history of entities already on screen', async () => {
        const fight = [
            { EventId: 1, At: 100, Id: '9', Name: 'boss', RaceId: 7603, Height: 1, Weight: 1, Upper: 1, Lower: 1, GuildName: '', OwnerId: '' },
            { EventId: 4, At: 100, Id: '9', CCId: 803, DisableAt: 0, AttackerId: '', Params: {} },
            { EventId: 5, At: 110, Id: '9', CCId: 803 },
        ];
        const s = createBackendSession({ url: 'u', history: false });
        s.clearData();
        // The same fight is still in the live data when its record is loaded (or a record loads twice).
        sockets[0].onEvent(fight);
        const text = fight.map(e => JSON.stringify(e)).join('\n');
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => text })));
        await s.loadBattleRecord('x.ndjson');
        await s.loadBattleRecord('x.ndjson');
        const hist = actorManager.value.entityMap['9'].conditionHistory;
        expect(hist.map(st => st.At)).toEqual([100, 110]);
        expect(computeCCCoverage(hist, [803], 100, 120).onSec).toBe(10);
        vi.unstubAllGlobals();
        s.clearData();
    });

    const gm = (id: string, at = 1) => ({ EventId: 45, At: at, AtMs: at * 1000, Id: id, Opcode: '526C', Type: '*/1', From: 'a', SenderKind: 0, Message: 'm' + id });

    it('the user 清除 and a loaded record keep live chat', async () => {
        const s = createBackendSession({ url: 'u', history: false });
        sockets[0].onEvent([gm('1')]);
        s.clearData();
        expect(liveGameMessages.value).toHaveLength(1);
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => '' })));
        await s.loadBattleRecord('x.ndjson');
        expect(liveGameMessages.value).toHaveLength(1);
        vi.unstubAllGlobals();
        s.clearData();
    });

    it('a history reconnect and a source change empty chat and bump the epoch', () => {
        createBackendSession({ url: 'u', history: true });
        const before = chatEpoch.value;
        sockets[0].onEvent([gm('1')]);
        sockets[0].onConnect(true);
        expect(liveGameMessages.value).toHaveLength(0);
        sockets[0].onEvent([gm('2'), { EventId: -2, At: 2, Id: '0', Reason: 'live' }]);
        expect(liveGameMessages.value).toHaveLength(0);
        expect(chatEpoch.value).toBe(before + 2);
    });

    it('reloadFromServer routes buffered live chat and keeps it', async () => {
        const s = createBackendSession({ url: 'u', history: false });
        sockets[0].onEvent([gm('1')]);
        vi.stubGlobal('fetch', vi.fn(async () => {
            sockets[0].onEvent([gm('2')]);
            return { ok: true, status: 200, text: async () => '' };
        }));
        await s.reloadFromServer();
        expect(liveGameMessages.value.map(e => e.Id)).toEqual(['1', '2']);
        vi.unstubAllGlobals();
        s.clearData();
    });

    it('rewards survive zone changes; a run start is recorded on entering a dungeon', () => {
        resetRewards();
        const s = createBackendSession({ url: 'u', history: false });
        sockets[0].onEvent([{ EventId: -7, At: 1, Id: '0', InDungeon: true }]);
        expect(liveRewards.value.runStart).toBe(1);
        sockets[0].onEvent([{ EventId: 43, Id: '1', At: 2, Items: [{ ItemClass: 6, Count: 1 }] }]);
        sockets[0].onEvent([{ EventId: -3, At: 3, Id: '0' }]);
        sockets[0].onEvent([{ EventId: -7, At: 4, Id: '0', InDungeon: false }]);
        expect(liveRewards.value.runStart).toBeNull();
        sockets[0].onEvent([{ EventId: -7, At: 5, Id: '0', InDungeon: true }]);
        sockets[0].onEvent([{ EventId: -7, At: 6, Id: '0', InDungeon: true }]); // sub-map inside the run
        expect(liveRewards.value.runStart).toBe(5);
        expect(liveRewards.value.chests).toHaveLength(1);
        expect(s.inDungeon.value).toBe(true);
        s.clearData();
        expect(liveRewards.value.chests).toHaveLength(0);
    });

    it('stores game messages and a replay start empties them', () => {
        createBackendSession({ url: 'u', history: false });
        const msg = { EventId: 45, At: 1, AtMs: 1000, Id: '1', Opcode: '526C', Type: '*/1', From: 'a', SenderKind: 0, Message: 'hi' };
        sockets[0].onEvent([msg]);
        expect(liveGameMessages.value).toHaveLength(1);
        sockets[0].onEvent([{ EventId: -2, At: 2, Id: '0', Reason: 'replay' }]);
        expect(liveGameMessages.value).toHaveLength(0);
    });
});
