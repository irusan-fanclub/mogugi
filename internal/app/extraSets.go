package app

import (
	"reflect"
	"sort"
	"strconv"
	"time"

	"github.com/mickey9910326/mogugi/lib/event"
	"github.com/mickey9910326/mogugi/lib/packet"
)

// The extra equipment sets (額外裝備欄) sit in pockets 2000-2179, nine a set,
// and their echo stones in 3100-3159, three a set by its number in the game.
const (
	extraSetFirstPocket = 2000
	extraSetSlots       = 9
	extraSetEndPocket   = extraSetFirstPocket + packet.MaxExtraSets*extraSetSlots

	extraEchoFirstPocket = 3100
	extraEchoSlots       = 3
	extraEchoEndPocket   = extraEchoFirstPocket + packet.MaxExtraSets*extraEchoSlots
)

// A switch moves its items one packet at a time; moves without a switch are
// published once they have been quiet for this long.
const extraSetsSettle = 500 * time.Millisecond

// The titles of a switch arrive in the same burst as its 0xAC8F.
const extraTitlesBurst = time.Second

// extraSetOptions is of the last 0x5BEB; another character's login leaves it unused.
type extraSetOptions struct {
	owner uint64
	sets  map[int]packet.ExtraSetOption
}

// extraSetTitled tells whether the set in use has titles of its own. The stored
// ones do not when they are 0: worn titles may have been none before the switch.
type extraSetTitled struct {
	set    int32
	titled bool
}

func isExtraSetPocket(pocket uint32) bool {
	return pocket >= extraSetFirstPocket && pocket < extraSetEndPocket
}

func isExtraEchoPocket(pocket uint32) bool {
	return pocket >= extraEchoFirstPocket && pocket < extraEchoEndPocket
}

// inExtraSets reports whether it counts for the sets: an item in one, or a switch item.
func inExtraSets(it packet.InventoryItem) bool {
	return isExtraSetPocket(it.Pocket) || isExtraEchoPocket(it.Pocket) || it.ItemID == packet.ExtraSetItemID
}

func (t *eventPublisher) dropExtraSetsLocked() {
	t.ownerExtraSet = nil
	t.extraTitles = nil
	t.extraTitlesAt = nil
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
	var options map[int]packet.ExtraSetOption
	if t.extraSetOptions != nil && t.extraSetOptions.owner == t.ownerId {
		options = t.extraSetOptions.sets
	}
	byFirst := map[uint32]int{}
	for i, first := range t.extraSetPocketsLocked() {
		byFirst[first] = i
		o := options[i]
		e.Sets = append(e.Sets, event.ExtraSet{
			Index: i, Name: o.Name, Swap: o.Slots, Items: []event.ExtraSetItem{},
			EchoSwap: o.EchoSlots, EchoStones: []event.ExtraSetItem{},
		})
	}
	// Without the set in use the worn gear cannot be told from the own one.
	if n := t.ownerExtraSet; n != nil && int(*n) < len(e.Sets) {
		active := *n
		e.Active = &active
	}
	for i := range e.Sets {
		if e.Active != nil && int(*e.Active) == i {
			e.Sets[i].Titles, e.OwnTitles = t.titlesInUseLocked(i)
		} else if t.extraTitles != nil { // a set that never had titles is not in the list
			e.Sets[i].Titles = &event.ExtraSetTitles{}
			if stored := t.extraTitles[i]; stored != (packet.OwnerTitles{}) {
				e.Sets[i].Titles = titlePair(stored)
			}
		}
	}
	for _, it := range t.ownerItems {
		cell := event.ExtraSetItem{EID: strconv.FormatUint(it.EID, 10)}
		if isExtraEchoPocket(it.Pocket) {
			n := it.Pocket - extraEchoFirstPocket
			if i := int(n / extraEchoSlots); i < len(e.Sets) {
				cell.Slot, cell.Item = n%extraEchoSlots, indexItemFromInventory(it)
				e.Sets[i].EchoStones = append(e.Sets[i].EchoStones, cell)
			}
			continue
		}
		if !isExtraSetPocket(it.Pocket) {
			continue
		}
		cell.Slot = (it.Pocket - extraSetFirstPocket) % extraSetSlots
		if i, ok := byFirst[it.Pocket-cell.Slot]; ok {
			cell.Item = indexItemFromInventory(it)
			e.Sets[i].Items = append(e.Sets[i].Items, cell)
		}
	}
	for _, s := range e.Sets {
		sortExtraSetItems(s.Items)
		sortExtraSetItems(s.EchoStones)
	}
	return e
}

func sortExtraSetItems(items []event.ExtraSetItem) {
	sort.Slice(items, func(i, j int) bool {
		if items[i].Slot != items[j].Slot {
			return items[i].Slot < items[j].Slot
		}
		return items[i].EID < items[j].EID
	})
}

func titlePair(p packet.OwnerTitles) *event.ExtraSetTitles {
	return &event.ExtraSetTitles{TitleId: &p.TitleId, OptionTitleId: &p.OptionTitleId}
}

// titlesInUseLocked returns the titles of the set in use, which are worn, and
// the own ones, which its place holds; nil when not known. Caller holds t.Lock.
func (t *eventPublisher) titlesInUseLocked(set int) (titles, own *event.ExtraSetTitles) {
	if t.extraTitles == nil || t.ownerProfile == nil || t.ownerProfile.Titles == nil {
		return nil, nil
	}
	stored, worn := t.extraTitles[set], *t.ownerProfile.Titles
	none := packet.OwnerTitles{}
	known := t.extraTitled
	switch {
	case stored != none, known != nil && int(known.set) == set && known.titled:
		return titlePair(worn), titlePair(stored)
	case worn == none, known != nil && int(known.set) == set:
		return &event.ExtraSetTitles{}, titlePair(worn)
	}
	return nil, nil
}

// handleExtraSetTitles applies the title changes of a 0x21208: all sets after a
// snapshot, then the two sets of a switch. Editing a set sends none.
func (t *eventPublisher) handleExtraSetTitles(p *packet.GamePacket) {
	changes := packet.ParseExtraSetTitles(p.Msg)
	if len(changes) == 0 {
		return
	}
	t.Lock()
	defer t.Unlock()
	if p.Id == 0 || p.Id != t.ownerId {
		return
	}
	first := t.extraTitles == nil
	if first {
		t.extraTitles = map[int]packet.OwnerTitles{}
		t.extraTitlesAt = map[int]time.Time{}
	}
	for _, c := range changes {
		pair := t.extraTitles[c.Set]
		if c.Option {
			pair.OptionTitleId = c.TitleId
		} else {
			pair.TitleId = c.TitleId
		}
		t.extraTitles[c.Set] = pair
		if !first {
			t.extraTitlesAt[c.Set] = p.At
		}
	}
	t.extraSetsMovedAt = p.At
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
	if last != nil && reflect.DeepEqual(last.Active, e.Active) &&
		reflect.DeepEqual(last.OwnTitles, e.OwnTitles) && reflect.DeepEqual(last.Sets, e.Sets) {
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

// settleWornRemovals drops the worn items that did not come back: a moved one
// does so within the same burst.
func (t *eventPublisher) settleWornRemovals(now time.Time) {
	t.Lock()
	gone := false
	for eid, at := range t.wornRemovedAt {
		if now.Sub(at) >= extraSetsSettle {
			delete(t.wornRemovedAt, eid)
			delete(t.ownerItems, eid)
			gone = true
		}
	}
	t.Unlock()
	if gone {
		t.publishOwnerEquipment(now.Unix())
	}
}

// handleOwnerItemRemove applies a 0x59E1 to the extra sets. A worn item waits
// for its 0x59E0, so that a switch does not show it as gone.
func (t *eventPublisher) handleOwnerItemRemove(p *packet.GamePacket) {
	if len(p.Msg) < 2 || p.Msg[0].Type() != packet.MessageElemTypeLong || p.Msg[1].Type() != packet.MessageElemTypeInt {
		return
	}
	eid := p.Msg[0].Data().(uint64)
	from := p.Msg[1].Data().(uint32)

	t.Lock()
	defer t.Unlock()
	it, ok := t.ownerItems[eid]
	if !ok || p.Id != t.ownerId || it.Pocket != from {
		return
	}
	if equipPockets[from] {
		if t.wornRemovedAt == nil {
			t.wornRemovedAt = map[uint64]time.Time{}
		}
		t.wornRemovedAt[eid] = p.At
		return
	}
	if !inExtraSets(it) {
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
		t.extraTitled = nil
		if t.extraTitles != nil {
			stored := t.extraTitles[int(n)]
			// A set without titles leaves its place alone.
			at, changed := t.extraTitlesAt[int(n)]
			changed = changed && p.At.Sub(at) < extraTitlesBurst
			t.extraTitled = &extraSetTitled{set: n, titled: changed || stored != (packet.OwnerTitles{})}
		}
	}
	t.Unlock()
	if isOwner {
		t.publishExtraSets(p.At.Unix())
	}
}
