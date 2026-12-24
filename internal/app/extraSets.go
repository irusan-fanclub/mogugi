package app

import (
	"reflect"
	"sort"
	"strconv"
	"time"

	"github.com/mickey9910326/mogugi/lib/event"
	"github.com/mickey9910326/mogugi/lib/packet"
)

// The extra equipment sets (額外裝備欄) sit in pockets 2000-2179, nine a set.
const (
	extraSetFirstPocket = 2000
	extraSetSlots       = 9
	extraSetEndPocket   = extraSetFirstPocket + packet.MaxExtraSets*extraSetSlots
)

// A switch moves its items one packet at a time; moves without a switch are
// published once they have been quiet for this long.
const extraSetsSettle = 500 * time.Millisecond

// extraSetNames is the names of the last 0x5BEB; another character's login leaves them unused.
type extraSetNames struct {
	owner uint64
	names map[int]string
}

func isExtraSetPocket(pocket uint32) bool {
	return pocket >= extraSetFirstPocket && pocket < extraSetEndPocket
}

// inExtraSets reports whether it counts for the sets: an item in one, or a switch item.
func inExtraSets(it packet.InventoryItem) bool {
	return isExtraSetPocket(it.Pocket) || it.ItemID == packet.ExtraSetItemID
}

func (t *eventPublisher) dropExtraSetsLocked() {
	t.ownerExtraSet = nil
	t.lastExtraSets = nil
	t.extraSetsMovedAt = time.Time{}
}

// extraSetPocketsLocked returns the first pocket of each set by its number in
// the game: the order of the EIDs of the switch items. Nil when they make no
// sense. Caller holds t.Lock.
func (t *eventPublisher) extraSetPocketsLocked() []uint32 {
	var tools []packet.InventoryItem
	for _, it := range t.ownerItems {
		if it.ItemID == packet.ExtraSetItemID {
			tools = append(tools, it)
		}
	}
	sort.Slice(tools, func(i, j int) bool { return tools[i].EID < tools[j].EID })
	seen := map[uint32]bool{}
	var out []uint32
	for _, it := range tools {
		first := it.ExtraSetPocket
		if !isExtraSetPocket(first) || (first-extraSetFirstPocket)%extraSetSlots != 0 || seen[first] {
			return nil
		}
		seen[first] = true
		out = append(out, first)
	}
	return out
}

// extraSetsEventLocked builds the event; sets without items are included.
// Caller holds t.Lock.
func (t *eventPublisher) extraSetsEventLocked(at int64) *event.EventOwnerExtraSets {
	e := &event.EventOwnerExtraSets{
		EventBase: event.EventBase{
			EventId: event.EventIdOwnerExtraSets,
			At:      at,
			Id:      strconv.FormatUint(t.ownerId, 10),
		},
		Sets: []event.ExtraSet{},
	}
	var names map[int]string
	if t.extraSetNames != nil && t.extraSetNames.owner == t.ownerId {
		names = t.extraSetNames.names
	}
	byFirst := map[uint32]int{}
	for i, first := range t.extraSetPocketsLocked() {
		byFirst[first] = i
		e.Sets = append(e.Sets, event.ExtraSet{Index: i, Name: names[i], Items: []event.ExtraSetItem{}})
	}
	// Without the set in use the worn gear cannot be told from the own one.
	if n := t.ownerExtraSet; n != nil && int(*n) < len(e.Sets) {
		active := *n
		e.Active = &active
	}
	for _, it := range t.ownerItems {
		if !isExtraSetPocket(it.Pocket) {
			continue
		}
		slot := (it.Pocket - extraSetFirstPocket) % extraSetSlots
		i, ok := byFirst[it.Pocket-slot]
		if !ok {
			continue
		}
		e.Sets[i].Items = append(e.Sets[i].Items, event.ExtraSetItem{
			Slot: slot, EID: strconv.FormatUint(it.EID, 10), Item: indexItemFromInventory(it),
		})
	}
	for _, s := range e.Sets {
		sort.Slice(s.Items, func(i, j int) bool {
			if s.Items[i].Slot != s.Items[j].Slot {
				return s.Items[i].Slot < s.Items[j].Slot
			}
			return s.Items[i].EID < s.Items[j].EID
		})
	}
	return e
}

// publishExtraSets sends the sets unless they are the same as last time.
func (t *eventPublisher) publishExtraSets(at int64) {
	t.Lock()
	t.extraSetsMovedAt = time.Time{}
	if t.ownerItems == nil {
		t.Unlock()
		return
	}
	e := t.extraSetsEventLocked(at)
	last := t.lastExtraSets
	if last != nil && reflect.DeepEqual(last.Active, e.Active) && reflect.DeepEqual(last.Sets, e.Sets) {
		t.Unlock()
		return
	}
	t.lastExtraSets = e
	t.Unlock()
	t.publish(e)
}

// settleExtraSets publishes moves that no switch reply followed.
func (t *eventPublisher) settleExtraSets(now time.Time) {
	t.Lock()
	due := !t.extraSetsMovedAt.IsZero() && now.Sub(t.extraSetsMovedAt) >= extraSetsSettle
	t.Unlock()
	if due {
		t.publishExtraSets(now.Unix())
	}
}

// handleOwnerItemRemove applies a 0x59E1 to the extra sets only: a moved item
// comes back with its 0x59E0, and the worn set waits for that.
func (t *eventPublisher) handleOwnerItemRemove(p *packet.GamePacket) {
	if len(p.Msg) < 2 || p.Msg[0].Type() != packet.MessageElemTypeLong || p.Msg[1].Type() != packet.MessageElemTypeInt {
		return
	}
	eid := p.Msg[0].Data().(uint64)
	from := p.Msg[1].Data().(uint32)

	t.Lock()
	defer t.Unlock()
	if it, ok := t.ownerItems[eid]; !ok || p.Id != t.ownerId || it.Pocket != from || !inExtraSets(it) {
		return
	}
	delete(t.ownerItems, eid)
	t.extraSetsMovedAt = p.At
}

// handleExtraSetSwitch applies 0xAC8F, which follows the moves of the switch.
func (t *eventPublisher) handleExtraSetSwitch(p *packet.GamePacket) {
	n, ok := packet.ParseExtraSetSwitch(p.Msg)
	if !ok {
		return
	}
	t.Lock()
	isOwner := p.Id != 0 && p.Id == t.ownerId
	if isOwner && t.ownerItems != nil {
		t.ownerExtraSet = &n
	}
	t.Unlock()
	if isOwner {
		t.publishExtraSets(p.At.Unix())
	}
}
