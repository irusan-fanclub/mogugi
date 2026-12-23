package app

import (
	"slices"
	"strconv"
	"time"

	"github.com/mickey9910326/mogugi/lib/event"
	"github.com/mickey9910326/mogugi/lib/packet"
)

// partyRoster is one character's party as its party packets describe it.
type partyRoster struct {
	// known: a full list or a leave was seen, so 0x8E96 no longer seeds it.
	known   bool
	members []event.PartyMember
	at      int64 // unix second of the last change
}

func (r *partyRoster) has(id string) bool {
	return slices.ContainsFunc(r.members, func(m event.PartyMember) bool { return m.Id == id })
}

func (r *partyRoster) add(m event.PartyMember) bool {
	for i := range r.members {
		if r.members[i].Id == m.Id {
			if r.members[i].Name == m.Name || m.Name == "" {
				return false
			}
			r.members[i].Name = m.Name
			return true
		}
	}
	r.members = append(r.members, m)
	return true
}

func (r *partyRoster) remove(id string) bool {
	n := len(r.members)
	r.members = slices.DeleteFunc(r.members, func(m event.PartyMember) bool { return m.Id == id })
	return len(r.members) != n
}

// partyMemberSkip is the fixed run between a record's name and its
// condition count: byte, region, x, y, dead flag, HP%, MP%, int, byte, short, 4 ints.
const partyMemberSkip = 14

// parsePartyBody reads one record from its Long eid: eid, name, the fixed
// run, the condition pairs, three ints. ok is false on a type mismatch.
func parsePartyBody(msg packet.Message, i int) (m event.PartyMember, next int, ok bool) {
	if i+1 >= len(msg) || msg[i].Type() != packet.MessageElemTypeLong || msg[i+1].Type() != packet.MessageElemTypeString {
		return m, i, false
	}
	m = event.PartyMember{
		Id:   strconv.FormatUint(msg[i].Data().(uint64), 10),
		Name: msg[i+1].Data().(string),
	}
	j := i + 2 + partyMemberSkip
	if j >= len(msg) || msg[j].Type() != packet.MessageElemTypeInt {
		return m, i, false
	}
	conds := int(msg[j].Data().(uint32))
	j++
	for k := 0; k < conds; k++ {
		if j+1 >= len(msg) || msg[j].Type() != packet.MessageElemTypeInt || msg[j+1].Type() != packet.MessageElemTypeString {
			return m, i, false
		}
		j += 2
	}
	j += 3
	if j > len(msg) {
		return m, i, false
	}
	return m, j, true
}

// parsePartyMember reads a member record (Int slot first) and skips the
// pets after it: a Long 0 ends them, a non-zero Long starts a pet body.
func parsePartyMember(msg packet.Message, i int) (event.PartyMember, int, bool) {
	if i >= len(msg) || msg[i].Type() != packet.MessageElemTypeInt {
		return event.PartyMember{}, i, false
	}
	m, j, ok := parsePartyBody(msg, i+1)
	if !ok {
		return m, i, false
	}
	for j < len(msg) && msg[j].Type() == packet.MessageElemTypeLong {
		if msg[j].Data().(uint64) == 0 {
			j++
			break
		}
		var pet bool
		if _, j, pet = parsePartyBody(msg, j); !pet {
			return m, i, false
		}
	}
	return m, j, true
}

// partyListHead is the element count before the first member record of
// 0x8E95/0x8E98; the member count is the last of them.
const partyListHead = 14

// parsePartyList reads the full roster of 0x8E95/0x8E98.
func parsePartyList(msg packet.Message) ([]event.PartyMember, bool) {
	if len(msg) < partyListHead || msg[partyListHead-1].Type() != packet.MessageElemTypeInt {
		return nil, false
	}
	n := int(msg[partyListHead-1].Data().(uint32))
	out := make([]event.PartyMember, 0, n)
	i := partyListHead
	for k := 0; k < n; k++ {
		m, next, ok := parsePartyMember(msg, i)
		if !ok {
			return nil, false
		}
		out = append(out, m)
		i = next
	}
	return out, true
}

// handleParty applies one party packet to its receiver's roster, and
// publishes the roster when the receiver is the local character.
func (t *eventPublisher) handleParty(p *packet.GamePacket) {
	t.Lock()
	r := t.parties[p.Id]
	if r == nil {
		r = &partyRoster{}
		if t.parties == nil {
			t.parties = map[uint64]*partyRoster{}
		}
		t.parties[p.Id] = r
	}
	changed := false
	switch p.Op {
	case packet.OpcodePartyCreated, packet.OpcodePartyJoined:
		if list, ok := parsePartyList(p.Msg); ok {
			changed = !slices.Equal(r.members, list) || !r.known
			r.members, r.known = list, true
		}
	case packet.OpcodePartyMemberJoined:
		if m, _, ok := parsePartyMember(p.Msg, 0); ok {
			changed = r.add(m)
		}
	case packet.OpcodePartyMemberLeft:
		if len(p.Msg) > 0 && p.Msg[0].Type() == packet.MessageElemTypeLong {
			if eid := p.Msg[0].Data().(uint64); eid == p.Id {
				changed = len(r.members) > 0
				r.members = nil
			} else {
				changed = r.remove(strconv.FormatUint(eid, 10))
			}
			r.known = true
		}
	case packet.OpcodePartyLeft, packet.OpcodePartyRemoved:
		changed = len(r.members) > 0
		r.members, r.known = nil, true
	case packet.OpcodePartyMemberUpdate:
		// Only seeds a roster no list has described (mogugi started mid-party).
		if !r.known && len(p.Msg) > 3 && p.Msg[2].Type() == packet.MessageElemTypeLong && p.Msg[3].Type() == packet.MessageElemTypeString {
			id := strconv.FormatUint(p.Msg[2].Data().(uint64), 10)
			if !r.has(id) {
				changed = r.add(event.PartyMember{Id: id, Name: p.Msg[3].Data().(string)})
			}
		}
	}
	if changed {
		r.at = p.At.Unix()
	}
	own := changed && p.Id != 0 && p.Id == t.ownerId
	var e *event.EventParty
	if own {
		e = t.partyEventLocked(p.Id)
	}
	t.Unlock()
	if e != nil {
		t.publish(e)
	}
}

// forgetParty drops character id's roster at login: 0x8E98 follows if it is
// still in a party, and nothing says so if the party ended while it was away.
func (t *eventPublisher) forgetParty(id uint64, at time.Time) {
	t.Lock()
	r := t.parties[id]
	delete(t.parties, id)
	var e *event.EventParty
	if r != nil && len(r.members) > 0 && id == t.ownerId {
		e = t.partyEventLocked(id)
		e.At = at.Unix()
	}
	t.Unlock()
	if e != nil {
		t.publish(e)
	}
}

// seedSettle is how long an appear waits before it is judged: a map change's
// appears arrive before its 0x6599, so the region they belong to is known
// only once the location packet has come.
const seedSettle = 2 * time.Second

type seedCandidate struct {
	m  event.PartyMember
	at time.Time
}

// noteSeedLocked queues another player's appear for settlePartySeeds while
// the owner's roster is unknown. The owner may be unknown too: the location
// packet after the appears names it. Caller holds the lock.
func (t *eventPublisher) noteSeedLocked(e *packet.EntityInfo, at time.Time) {
	if e.Id == t.ownerId || !playerRaceSet[e.RaceId] {
		return
	}
	if r := t.parties[t.ownerId]; r != nil && r.known {
		return
	}
	t.seedPending = append(t.seedPending, seedCandidate{event.PartyMember{Id: strconv.FormatUint(e.Id, 10), Name: e.Name}, at})
}

// dropSeedLocked forgets a queued appear whose entity left before it settled.
func (t *eventPublisher) dropSeedLocked(id uint64) {
	s := strconv.FormatUint(id, 10)
	t.seedPending = slices.DeleteFunc(t.seedPending, func(c seedCandidate) bool { return c.m.Id == s })
}

// settlePartySeeds adds the settled appears to the owner's unknown roster
// when the owner is in a dungeon, which holds only the party (started
// mid-party, no party packet comes); elsewhere they are dropped.
func (t *eventPublisher) settlePartySeeds(now time.Time) {
	t.Lock()
	if len(t.seedPending) == 0 || now.Sub(t.seedPending[0].at) < seedSettle {
		t.Unlock()
		return
	}
	n := 0
	for n < len(t.seedPending) && now.Sub(t.seedPending[n].at) >= seedSettle {
		n++
	}
	settled := t.seedPending[:n]
	t.seedPending = slices.Clone(t.seedPending[n:])
	var e *event.EventParty
	if t.isDungeonRegionLocked(t.lastRegion) && t.ownerId != 0 {
		r := t.parties[t.ownerId]
		if r == nil {
			r = &partyRoster{}
			if t.parties == nil {
				t.parties = map[uint64]*partyRoster{}
			}
			t.parties[t.ownerId] = r
		}
		changed := false
		owner := strconv.FormatUint(t.ownerId, 10)
		for _, c := range settled {
			if c.m.Id != owner && !r.known && r.add(c.m) {
				changed = true
				r.at = c.at.Unix()
			}
		}
		if changed {
			e = t.partyEventLocked(t.ownerId)
		}
	}
	t.Unlock()
	if e != nil {
		t.publish(e)
	}
}

// partyEventLocked is the roster event of character id (empty when no
// party is known). Caller holds the lock.
func (t *eventPublisher) partyEventLocked(id uint64) *event.EventParty {
	e := &event.EventParty{EventBase: event.EventBase{EventId: event.EventIdParty, Id: strconv.FormatUint(id, 10)}}
	if r := t.parties[id]; r != nil {
		e.At = r.at
		e.Members = slices.Clone(r.members)
	}
	return e
}
