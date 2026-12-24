import * as p from '@/protocols';
import type { FarmRecord } from '@/lib/characterInfo';
import type { TuairimReading } from '@/lib/tuairim';

export interface EventSink {
    messageBox(text: string): void;
    ownerName(name: string): void;
    captureStatus(e: p.eventCaptureStatus): void;
    ownerEquipment(items: p.ownerEquipmentItem[], totems: p.ownerEquipmentItem[] | null, magicCircles: p.ownerMagicCircles | null): void;
    ownerExtraSets(extraSets: p.ownerExtraSets): void;
    ownerReads(reads: p.ownerReads): void;
    ownerStats(panel: p.eventOwnerStats['Panel']): void;
    ownerProfile(profile: p.ownerProfile): void;
    ownerConditions(conditions: p.ownerCondition[] | null): void;
    ownerFarm(farm: FarmRecord): void;
    tuairim(r: TuairimReading): void;
    sessionReset(reason: string): void;
    configChanged(cfg: Record<string, unknown>): void;
    sourceChanged(state: p.sourceState): void;
    /** Drop on-screen battle data: the event source switched. */
    clearData(): void;
    /** The server dropped history before `at` (unix seconds). */
    historyEvicted(at: number, present?: string[]): void;
    /** A new battle segment started at `at` (unix seconds). */
    battleBoundary(at: number, present?: string[]): void;
    /** Whether the local player is inside a dungeon. */
    zone(inDungeon: boolean, at: number): void;
    battle(e: p.eventBase): void;
    /** One game message (chat, announcement, system line). */
    gameMessage(e: p.eventGameMessage): void;
    /** Chest events (43/44); they also continue on to `battle`. */
    chestOpened(e: p.eventChestOpened): void;
    partyChest(e: p.eventPartyChest): void;
    /** The live party roster (empty when solo); also continues on to `battle`. */
    party(members: { Id: string; Name: string }[]): void;
}

/** Routes one WS batch; negative ids without a handler are ignored. */
export function dispatchEvents(events: p.eventBase[], sink: EventSink): void {
    for (const event of events) {
        switch (event.EventId) {
            case p.eventIdMessageBox:
                sink.messageBox((event as p.eventMessageBox).Message);
                continue;
            case p.eventIdConfigChanged:
                sink.configChanged((event as p.eventConfigChanged).Config);
                continue;
            case p.eventIdSourceChanged: {
                const { Mode, File, Done, Total, Finished, Err, Notice, ClientVersion } = event as p.eventSourceChanged;
                sink.sourceChanged({ Mode, File, Done, Total, Finished, Err, Notice, ClientVersion });
                continue;
            }
            case p.eventIdCaptureStatus:
                sink.captureStatus(event as p.eventCaptureStatus);
                continue;
            case p.eventIdHistoryEvicted:
                sink.historyEvicted(event.At, (event as p.eventHistoryEvicted).Present);
                continue;
            case p.eventIdBattleBoundary:
                sink.battleBoundary(event.At, (event as p.eventBattleBoundary).Present);
                continue;
            case p.eventIdZone:
                sink.zone((event as p.eventZone).InDungeon, event.At);
                continue;
            case p.eventIdGameMessage:
                sink.gameMessage(event as p.eventGameMessage);
                continue;
            case p.eventIdChestOpened:
                sink.chestOpened(event as p.eventChestOpened);
                break;
            case p.eventIdPartyChest:
                sink.partyChest(event as p.eventPartyChest);
                break;
            case p.eventIdOwnerEquipment: {
                const e = event as p.eventOwnerEquipment;
                sink.ownerEquipment(e.Items, e.Totems ?? null, e.MagicCircles ?? null);
                continue;
            }
            case p.eventIdOwnerExtraSets: {
                const e = event as p.eventOwnerExtraSets;
                sink.ownerExtraSets({ active: e.Active, ...(e.OwnTitles && { ownTitles: e.OwnTitles }), sets: e.Sets });
                continue;
            }
            case p.eventIdOwnerReads: {
                const { Replay, Character, ExtraSets, Ticks, Circles, Farm } = event as p.eventOwnerReads;
                sink.ownerReads({ replay: Replay, character: Character, extraSets: ExtraSets, ticks: Ticks, circles: Circles, farm: Farm });
                continue;
            }
            case p.eventIdOwnerStats:
                sink.ownerStats((event as p.eventOwnerStats).Panel);
                continue;
            case p.eventIdOwnerProfile:
                sink.ownerProfile((event as p.eventOwnerProfile).Profile);
                continue;
            case p.eventIdOwnerConditions:
                sink.ownerConditions((event as p.eventOwnerConditions).conditions);
                continue;
            case p.eventIdOwnerFarm: {
                const e = event as p.eventOwnerFarm;
                sink.ownerFarm({ recorded: e.Recorded, count: e.Count, at: e.RecordedAt, items: e.Items ?? [] });
                continue;
            }
            case p.eventIdTuairim: {
                const e = event as p.eventTuairim;
                sink.tuairim({ value: e.Value, max: e.Max, at: e.At });
                continue;
            }
            case p.eventIdSessionReset:
{
                const reason = (event as p.eventSessionReset).Reason;
                sink.sessionReset(reason);
                // One source at a time: entering and leaving a replay both reset the screen.
                if (reason === 'replay' || reason === 'live') sink.clearData();
            }
                continue;
            case p.eventIdOwnerCharacter:
                // Also reaches the actor manager (bard-song lane owner id).
                sink.ownerName((event as p.eventOwnerCharacter).Name);
                break;
            case p.eventIdParty:
                sink.party((event as p.eventParty).Members ?? []);
                break;
        }
        if (event.EventId < 0) continue;
        sink.battle(event);
    }
}
