package app

import (
	"cmp"
	"maps"
	"reflect"
	"slices"
	"strconv"
	"time"

	"github.com/irusan-fanclub/mogugi/lib/event"
	"github.com/irusan-fanclub/mogugi/lib/packet"
	"github.com/irusan-fanclub/mogugi/lib/util"
)

// Changes arrive up to 199 times a second, mostly re-adding what is there.
const ownerConditionsInterval = time.Second

// setOwnerConditions replaces the list with a snapshot's (nil when unread) and
// publishes it at once if it differs.
func (t *eventPublisher) setOwnerConditions(list []packet.OwnerCondition, at int64) {
	t.Lock()
	t.stopConditionTimerLocked()
	t.ownerConds = nil
	if list != nil {
		t.ownerConds = make(map[uint32]packet.OwnerCondition, len(list))
		for _, c := range list {
			t.ownerConds[c.Id] = c
		}
	}
	t.condAt = at
	queued := t.queueConditionsLocked()
	sendNow := queued && (len(t.pendingEvents) >= _maxPendingEvents || time.Since(t.lastSentAt) >= _eventFlushInterval)
	t.Unlock()
	if sendNow {
		t.flushNow()
	}
}

// updateOwnerCondition applies the owner's 0xA028. It is ignored before the
// first snapshot, as the rest of the list is unknown.
func (t *eventPublisher) updateOwnerCondition(p *packet.GamePacket, cond *packet.CharacterConditionPacket) {
	next := packet.OwnerCondition{Id: cond.CCId}
	if cond.IsEnable {
		params, ok := p.Msg[3].Data().(string)
		if !ok {
			return
		}
		// The parser has checked that element 2 is a Long.
		next.Params, next.Expiry = params, p.Msg[2].Data().(uint64)
	}

	t.Lock()
	defer t.Unlock()
	if t.ownerConds == nil || p.Id == 0 || p.Id != t.ownerId {
		return
	}
	old, had := t.ownerConds[next.Id]
	switch {
	case !cond.IsEnable && had:
		delete(t.ownerConds, next.Id)
	case cond.IsEnable && (!had || old != next):
		t.ownerConds[next.Id] = next
	default:
		return
	}
	t.condAt = p.At.Unix()
	if t.condStop != nil {
		return
	}
	after := t.condAfter
	if after == nil {
		after = func(d time.Duration, f func()) func() bool { return time.AfterFunc(d, f).Stop }
	}
	gen := t.condGen
	t.condStop = after(ownerConditionsInterval, func() { t.flushOwnerConditions(gen) })
}

// flushOwnerConditions runs on the timer's goroutine, so it only queues:
// flushing here could reorder the dungeon log's batches with loop()'s.
func (t *eventPublisher) flushOwnerConditions(gen int) {
	t.Lock()
	defer t.Unlock()
	if gen != t.condGen || (t.ctx != nil && t.ctx.Err() != nil) {
		return
	}
	t.condStop = nil
	t.queueConditionsLocked()
}

// queueConditionsLocked queues the list if it differs from the last one, under
// the lock that read the state so that a reset cannot get in between.
func (t *eventPublisher) queueConditionsLocked() bool {
	e := t.ownerConditionsEventLocked(t.condAt)
	if !t.condForce && reflect.DeepEqual(e.Conditions, t.condSent) {
		return false
	}
	t.condSent, t.condForce = e.Conditions, false
	t.pendingEvents = append(t.pendingEvents, e)
	return true
}

// ownerConditionsEventLocked lists the unexpired conditions by id, without
// their expiry, which clients do not get.
func (t *eventPublisher) ownerConditionsEventLocked(at int64) *event.EventOwnerConditions {
	e := &event.EventOwnerConditions{EventBase: event.EventBase{
		EventId: event.EventIdOwnerConditions, At: at, Id: strconv.FormatUint(t.ownerId, 10),
	}}
	if t.ownerConds == nil {
		return e
	}
	now := float64(time.Now().UnixMilli()) / 1000
	// A replay runs on the packets' clock.
	if at := t.packetAt.Load(); at > 0 && t.readOnly.Load() {
		now = float64(at)
	}
	e.Conditions = []packet.OwnerCondition{}
	for _, c := range slices.SortedFunc(maps.Values(t.ownerConds), func(a, b packet.OwnerCondition) int {
		return cmp.Compare(a.Id, b.Id)
	}) {
		end := t.clock.toLocalSec(util.MabiTimeUnixMilli(c.Expiry))
		if end != 0 && end <= now {
			continue
		}
		e.Conditions = append(e.Conditions, packet.OwnerCondition{Id: c.Id, Params: c.Params})
	}
	return e
}

func (t *eventPublisher) stopConditionTimerLocked() {
	if t.condStop != nil {
		t.condStop()
		t.condStop = nil
	}
	t.condGen++
}

// dropOwnerConditionsLocked forgets the list along with the other owner state.
func (t *eventPublisher) dropOwnerConditionsLocked() {
	t.stopConditionTimerLocked()
	t.ownerConds = nil
	t.condSent, t.condForce = nil, false
}
