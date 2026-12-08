import type { eventBardsong, eventBardsongPulse } from '@/protocols';
import type { EntityConditionState } from '@/eventActor';

// Synthetic CCId, not a real one — real CCIds top out at 10138, so
// 900000 + song id 206 stays clear of a bump.
//
// Its icon (cc 900206 in gamedata/icons.sqlite) is mapped by build-data.mjs to
// CC 624's icon (SYNTHETIC_CC_ICONS there). That build step only guards a
// missing source file; it can't catch this id itself drifting out of sync
// with SYNTHETIC_CC_ICONS's ccId — bardsongTrack.test.ts checks that instead.
export const BARDSONG_CC_ID = 900206;

// Seconds of buff one pulse grants. Every clean start→end pair across 60+
// logs is 20/30/40/50/60s, and the end notice always lands exactly 20s after
// the last pulse that listed the player.
export const BARDSONG_PULSE_SEC = 20;

// Safety net for the notice-only path (no pulses recorded): a sustained
// performance announces once and goes silent, so only a long cap is safe.
export const BARDSONG_MAX_SEC = 300;

// A local-player id and the second it was first reported; one session can
// switch characters, so pulses are read against the owner at their time.
export interface OwnerChange { At: number; Id: string }

// The owner logged in at `at`; before the first change, the first owner.
export function ownerAt(owners: readonly OwnerChange[], at: number): string {
    let id = owners[0]?.Id ?? '';
    for (const o of owners) {
        if (o.At > at) break;
        id = o.Id;
    }
    return id;
}

// Folds the song's events into a synthetic CC history for the local player.
//
// With pulses (logs written after the pulse packet was parsed): the lane is
// on for BARDSONG_PULSE_SEC after each pulse that lists the owner at its
// time, and the end notice may close it sooner. The announcement notice is ignored — it goes
// to the whole party even when the player was out of range, which painted
// whole performances on that never reached them.
//
// Without pulses (older logs) or with no owner known: the notice rules below.
//
// Both inputs are assumed sorted by At (they are pushed in arrival order);
// owners must be sorted by At.
export function buildBardsongConditionHistory(
    events: eventBardsong[], pulses: eventBardsongPulse[] = [], owners: readonly OwnerChange[] = [],
): EntityConditionState[] {
    if (pulses.length > 0 && owners.length > 0) return fromPulses(events, pulses, owners);
    return fromNotices(events);
}

function onState(at: number): EntityConditionState {
    return {
        At: at,
        // Unlike a real EntityCondition.At (bumped on every re-enable),
        // this At is fixed to when the run started, never refreshed.
        List: [{ Id: '', At: at, CCId: BARDSONG_CC_ID, DisableAt: 0, AttackerId: '', Params: {} }],
    };
}

function fromPulses(
    events: eventBardsong[], pulses: eventBardsongPulse[], owners: readonly OwnerChange[],
): EntityConditionState[] {
    type Step = { At: number; kind: 'end' | 'hit' };
    const steps: Step[] = [];
    for (const e of events) if (e.IsEnd) steps.push({ At: e.At, kind: 'end' });
    for (const p of pulses) if (!p.Stop && p.Targets.includes(ownerAt(owners, p.At))) steps.push({ At: p.At, kind: 'hit' });
    // An end and a fresh pulse in the same second can only be "expired,
    // then re-applied", so the end sorts first and the run simply continues.
    steps.sort((a, b) => a.At - b.At || (a.kind === 'end' ? -1 : 1) - (b.kind === 'end' ? -1 : 1));

    const out: EntityConditionState[] = [];
    let expiresAt = -1;   // <0: absent

    const off = (at: number) => {
        out.push({ At: at, List: [] });
        expiresAt = -1;
    };
    for (const s of steps) {
        if (expiresAt >= 0 && s.At >= expiresAt) off(expiresAt);
        if (s.kind === 'end') {
            if (expiresAt >= 0) off(s.At);
            continue;
        }
        if (expiresAt < 0) {
            const prev = out[out.length - 1];
            if (prev && prev.At === s.At && prev.List.length === 0) out.pop();   // refresh, not a gap
            else out.push(onState(s.At));
        }
        expiresAt = s.At + BARDSONG_PULSE_SEC;
    }
    if (expiresAt >= 0) off(expiresAt);   // live rebuilds replace this tail as pulses arrive
    return out;
}

// Only in old records (before v0.6.x); no longer produced.
// The buff is a single non-stacking state: a start turns it on (a repeated
// start only refreshes — the game re-announces every performance and the
// server sometimes double-sends), a single end turns it off. Depth counting
// is wrong here: starts are not balanced by ends.
function fromNotices(events: eventBardsong[]): EntityConditionState[] {
    const out: EntityConditionState[] = [];
    let present = false;
    let lastRefresh = 0;

    const off = (at: number) => {
        out.push({ At: at, List: [] });
        present = false;
    };

    for (const e of events) {
        if (present && e.At > lastRefresh + BARDSONG_MAX_SEC) {
            off(lastRefresh + BARDSONG_MAX_SEC);
        }
        if (e.IsEnd) {
            if (present) off(e.At);
            continue;
        }
        lastRefresh = e.At;
        if (!present) {
            present = true;
            out.push(onState(e.At));
        }
    }
    if (present) {
        // Live rebuilds replace this synthetic tail once a real end arrives.
        off(lastRefresh + BARDSONG_MAX_SEC);
    }

    return out;
}
