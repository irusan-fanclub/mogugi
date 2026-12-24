import { ref, type Ref } from 'vue';
import { LicenseRequiredError } from '@/lib/configApi';
import { SocketClient } from '@/lib/socketClient';
import { dispatchEvents } from '@/lib/eventDispatch';
import { eventIdChestOpened, eventIdGameMessage, eventIdPartyChest } from '@/protocols';
import type { eventBase, eventChestOpened, eventGameMessage, eventPartyChest, sourceState } from '@/protocols';
import { pushGameMessage, clearGameMessages } from '@/lib/chatStore';
import { onChestOpened, onPartyChest, onZone, resetRewards } from '@/lib/rewardsStore';
import {
    actorManager, dcManager, appEvent, clearTimeRange,
    captureStatus, liveParty, ownerCharacterName, ownerConditions, ownerEquipment, ownerExtraSets, ownerFarm, ownerMagicCircles, ownerProfile, ownerReads, ownerStats, ownerTotems, timeRangeMin, tuairim,
} from '@/store';

export interface BackendSession {
    connected: Ref<boolean>;
    ownerName: Ref<string>;
    source: Ref<sourceState | null>;
    notice: Ref<{ id: number; text: string } | null>;
    messageBox: Ref<string | null>;
    /** False until the server reports a zone. */
    inDungeon: Ref<boolean>;
    connect(): void;
    /** Closes the socket for good. */
    close(): void;
    clearData(): void;
    loadText(text: string): void;
    reloadFromServer(): Promise<void>;
    loadBattleRecord(file: string): Promise<void>;
}

/** Parses NDJSON text line by line; the last line needs no trailing newline. */
export function loadJsonData(text: string, onEvent: (e: eventBase) => void): void {
    let count = 0;
    for (const raw of text.split('\n')) {
        const line = raw.trim();
        if (!line) continue;
        count++;
        try {
            onEvent(JSON.parse(line));
        } catch (e) {
            console.error(e);
        }
    }
    console.log(`loaded ${count} events`);
}

function noticeText(reason: string): string {
    return reason === 'channel_switch' ? '偵測到換線'
        : reason === 'replay' ? '開始重播封包紀錄'
        : reason === 'live' ? '已回到即時擷取'
        : '偵測到連線異常';
}

// Live keeps a failed replay's file name for its banner; that is still live.
const sourceKey = (s: sourceState) => s.Mode === 'replay' ? `replay:${s.File}` : s.Mode;

export function createBackendSession(opts: {
    url: string; history: boolean; onBattleBoundary?: (at: number, present?: string[]) => void;
    /** The event source changed (replay ↔ live, or another file): drop state derived from the old one. */
    onSourceReset?: () => void;
}): BackendSession {
    const connected = ref(false);
    const ownerName = ref('');
    const source = ref<sourceState | null>(null);
    const notice = ref<{ id: number; text: string } | null>(null);
    const messageBox = ref<string | null>(null);
    const inDungeon = ref(false);
    let noticeId = 0;

    // Everything known about one character; the backend sends it after the name.
    const clearOwnerData = () => {
        ownerEquipment.value = [];
        ownerTotems.value = null;
        ownerMagicCircles.value = null;
        ownerExtraSets.value = null;
        ownerReads.value = null;
        ownerStats.value = null;
        ownerProfile.value = null;
        ownerConditions.value = null;
        ownerFarm.value = null;
        tuairim.value = null;
    };

    // True while a saved battle record is on screen; live eviction must not touch it.
    let recordLoaded = false;

    // full: a complete event stream follows, so entities go too (else their histories double).
    // The user's 清除 keeps them: live sends no re-appear for players still around.
    // chat: the event source changed or a history replay follows; else live messages stay.
    const clearData = (full = false, chat = false) => {
        recordLoaded = false;
        inDungeon.value = false;
        appEvent.value.dispatchEvent(new CustomEvent('clear'));
        if (full) actorManager.value.reset();
        else actorManager.value.clear();
        dcManager.value.clear();
        clearTimeRange();
        if (chat) clearGameMessages();
        resetRewards();
    };

    // Loaded records and buffered replays skip dispatchEvents, so feed the rewards store here.
    const feedLocal = (e: eventBase) => {
        if (e.EventId === eventIdChestOpened) onChestOpened(e as eventChestOpened);
        else if (e.EventId === eventIdPartyChest) onPartyChest(e as eventPartyChest);
        actorManager.value.onEvent(e);
    };
    const loadText = (text: string) => loadJsonData(text, feedLocal);
    // Live events buffered during a reload skip dispatchEvents too; chat needs them.
    const feedBuffered = (e: eventBase) => {
        feedLocal(e);
        if (e.EventId === eventIdGameMessage) pushGameMessage(e as eventGameMessage);
    };

    const socket = new SocketClient(opts.url);
    socket.onConnect = isConnected => {
        connected.value = isConnected;
        // History mode: the server replays the whole history on each connect.
        if (isConnected && opts.history) clearData(true, true);
    };
    socket.onEvent = (events) => dispatchEvents(events, {
        messageBox: (text) => { messageBox.value = (messageBox.value ?? '') + `${text}\n`; },
        ownerName: (name) => {
            if (name !== ownerName.value) clearOwnerData();
            ownerName.value = name; ownerCharacterName.value = name;
        },
        captureStatus: (e) => {
            captureStatus.value = {
                npcapOk: e.NpcapOk,
                gameDetected: e.GameDetected,
                capturing: e.Capturing,
                lastPacketAt: e.LastPacketAt,
            };
        },
        party: (members) => { liveParty.value = members; },
        ownerEquipment: (items, totems, magicCircles) => {
            ownerEquipment.value = items; ownerTotems.value = totems; ownerMagicCircles.value = magicCircles;
        },
        ownerExtraSets: (extraSets) => { ownerExtraSets.value = extraSets; },
        ownerReads: (reads) => { ownerReads.value = reads; },
        ownerStats: (panel) => { ownerStats.value = panel; },
        ownerProfile: (profile) => { ownerProfile.value = profile; },
        ownerConditions: (conditions) => { ownerConditions.value = conditions; },
        ownerFarm: (farm) => { ownerFarm.value = farm; },
        tuairim: (r) => { tuairim.value = r; },
        sessionReset: (reason) => {
            notice.value = { id: ++noticeId, text: noticeText(reason) };
            clearOwnerData();
        },
        configChanged: () => { /* callers read config on demand */ },
        sourceChanged: (state) => {
            // Also catches a switch made while this socket was disconnected.
            const prev = source.value;
            if (prev && sourceKey(prev) !== sourceKey(state)) opts.onSourceReset?.();
            source.value = state;
        },
        // A replay start also changes the source key, so this can run twice per switch; that is harmless.
        clearData: () => { clearData(true, true); opts.onSourceReset?.(); },
        historyEvicted: (at, present) => {
            if (recordLoaded) return;
            actorManager.value.evictBefore(at, present);
            dcManager.value.evictBefore(at);
            // A selected range reaching into dropped history no longer matches any data.
            if (timeRangeMin.value !== null && timeRangeMin.value < at) clearTimeRange();
        },
        battleBoundary: (at, present) => opts.onBattleBoundary?.(at, present),
        zone: (v, at) => {
            onZone(v, at, inDungeon.value);
            inDungeon.value = v;
        },
        battle: (e) => actorManager.value.onEvent(e),
        gameMessage: pushGameMessage,
        chestOpened: onChestOpened,
        partyChest: onPartyChest,
    });

    const reloadFromServer = async () => {
        const prevHandler = socket.onEvent;
        const buffered: eventBase[] = [];
        try {
            const res = await fetch('/api/packet_log');
            if (!res.ok) throw new Error(`failed to fetch data ${res.status}`);
            socket.onEvent = (e) => buffered.push(...e);
            const text = await res.text();
            clearData(true);
            loadText(text);
        } catch (e) {
            console.error(e);
            alert(`failed to load data ${e}`);
        } finally {
            socket.onEvent = prevHandler;
            for (const e of buffered) feedBuffered(e);
            buffered.length = 0;
        }
    };

    // Loads data only; the caller switches tabs.
    const loadBattleRecord = async (file: string) => {
        const res = await fetch('/api/battles/content?file=' + encodeURIComponent(file));
        if (res.status === 403) throw new LicenseRequiredError();
        if (!res.ok) throw new Error(`failed to fetch record ${res.status}`);
        const text = await res.text();
        clearData(true);
        loadText(text);
        recordLoaded = true;
    };

    return {
        connected, ownerName, source, notice, messageBox, inDungeon,
        connect: () => socket.connect(),
        close: () => socket.close(),
        clearData: () => clearData(), loadText, reloadFromServer, loadBattleRecord,
    };
}
