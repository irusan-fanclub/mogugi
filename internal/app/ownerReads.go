package app

import (
	"reflect"
	"strconv"

	"github.com/mickey9910326/mogugi/lib/event"
	"github.com/mickey9910326/mogugi/lib/packet"
)

// snapshotRead is the last 0x5209 of the current character.
type snapshotRead struct {
	at     int64 // 0 = none yet
	failed bool
}

// noteSnapshot keeps when the snapshot came. One with an unreadable head
// counts as the receiver's own, whose layout this version does not know.
func (t *eventPublisher) noteSnapshot(snap *packet.EntitySnapshot, at int64) {
	own := isOwnCharacterId(snap.Id)
	if snap.Id != 0 && !own {
		return
	}
	t.Lock()
	t.snapshot = snapshotRead{at: at, failed: !own || snap.Name == "" || t.ownerItems == nil}
	t.Unlock()
	t.publishOwnerReads(at)
}

// noteFarmFailure marks the receiver's farm as unreadable, unless it is known
// to be another player's.
func (t *eventPublisher) noteFarmFailure(p *packet.GamePacket, owner uint64) {
	if isOwnCharacterId(owner) && owner != p.Id {
		return
	}
	t.Lock()
	if p.Id == t.ownerId {
		t.farmFailed = true
	}
	t.Unlock()
	t.publishOwnerReads(p.At.Unix())
}

func (t *eventPublisher) dropOwnerReadsLocked() {
	t.snapshot = snapshotRead{}
	t.farmFailed = false
	t.lastReads = nil
}

// ownerReadsLocked tells which records of the character were read, and when.
// Caller holds t.Lock.
func (t *eventPublisher) ownerReadsLocked(at int64) *event.EventOwnerReads {
	e := &event.EventOwnerReads{
		EventBase: event.EventBase{EventId: event.EventIdOwnerReads, At: at, Id: strconv.FormatUint(t.ownerId, 10)},
		Replay:    t.readOnly.Load(),
	}
	s := t.snapshot
	e.Character = &event.ReadState{At: s.at, Failed: s.failed}
	if !s.failed {
		tools := 0
		for _, it := range t.ownerItems {
			if it.ItemID == packet.ExtraSetItemID {
				tools++
			}
		}
		unread := tools > 0 && (t.extraSetPocketsLocked() == nil || t.ownerExtraSet == nil)
		e.ExtraSets = &event.ReadState{At: s.at, Failed: unread}
		if o, ok := t.clientOptions[t.ownerId]; ok {
			e.Ticks = &event.ReadState{At: o.at, Failed: o.extraSets == nil}
			e.Circles = &event.ReadState{At: o.at, Failed: o.circles == nil}
		}
	}
	recorded := t.ownerFarm != nil && t.ownerFarm.Recorded
	if recorded || t.farmFailed {
		e.Farm = &event.ReadState{Failed: t.farmFailed}
		if recorded {
			e.Farm.At = t.ownerFarm.RecordedAt
		}
	}
	return e
}

// publishOwnerReads sends the states unless they are the same as last time;
// nothing before the first snapshot.
func (t *eventPublisher) publishOwnerReads(at int64) {
	t.Lock()
	if t.snapshot.at == 0 {
		t.Unlock()
		return
	}
	e := t.ownerReadsLocked(at)
	if last := t.lastReads; last != nil {
		same := *last
		same.At = e.At
		if reflect.DeepEqual(&same, e) {
			t.Unlock()
			return
		}
	}
	t.lastReads = e
	t.Unlock()
	t.publish(e)
}
