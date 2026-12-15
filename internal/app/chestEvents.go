package app

import (
	"encoding/binary"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/irusan-fanclub/mogugi/lib/event"
	"github.com/irusan-fanclub/mogugi/lib/packet"
)

// A chest's items arrive within 0-3 ms of its open; 10 ms keeps a margin.
const chestWindow = 10 * time.Millisecond

var pmrowRe = regexp.MustCompile(`PMROW="(\d+)"`)

type pendingChest struct {
	owner string
	at    time.Time
	items []event.ChestItem
}

// chestState holds the personal chest being collected and the current party
// chest. It has its own lock so SwitchReader can reset it.
type chestState struct {
	mu      sync.Mutex
	pending *pendingChest
	party   *event.EventPartyChest
}

// msgNum reads an integer element of any width.
func msgNum(p *packet.GamePacket, i int) (uint64, bool) {
	if i < 0 || i >= len(p.Msg) {
		return 0, false
	}
	switch v := p.Msg[i].Data().(type) {
	case uint8:
		return uint64(v), true
	case uint16:
		return uint64(v), true
	case uint32:
		return uint64(v), true
	case uint64:
		return v, true
	}
	return 0, false
}

// finishChestIfStale publishes the pending chest once a packet arrives past
// its window.
func (t *eventPublisher) finishChestIfStale(at time.Time) {
	t.chest.mu.Lock()
	c := t.chest.pending
	if c == nil || at.Sub(c.at) <= chestWindow {
		t.chest.mu.Unlock()
		return
	}
	t.chest.pending = nil
	t.chest.mu.Unlock()
	t.publishChest(c)
}

// flushChest publishes the pending chest and drops all chest state.
func (t *eventPublisher) flushChest() {
	t.chest.mu.Lock()
	c := t.chest.pending
	t.chest.pending = nil
	t.chest.party = nil
	t.chest.mu.Unlock()
	t.publishChest(c)
}

func (t *eventPublisher) publishChest(c *pendingChest) {
	if c == nil || len(c.items) == 0 {
		return
	}
	t.publish(&event.EventChestOpened{
		EventBase: event.EventBase{EventId: event.EventIdChestOpened, At: c.at.Unix(), Id: c.owner},
		Items:     c.items,
	})
}

// handlePropUpdate starts a personal chest on a 0x52D2 "open" carrying PMROW.
func (t *eventPublisher) handlePropUpdate(p *packet.GamePacket) {
	if len(p.Msg) == 0 || p.Msg[0].Type() != packet.MessageElemTypeString || p.Msg[0].Data().(string) != "open" {
		return
	}
	owner := ""
	for _, e := range p.Msg[1:] {
		if e.Type() != packet.MessageElemTypeString {
			continue
		}
		if m := pmrowRe.FindStringSubmatch(e.Data().(string)); m != nil {
			owner = m[1]
			break
		}
	}
	if owner == "" {
		return
	}
	t.chest.mu.Lock()
	prev := t.chest.pending
	t.chest.pending = &pendingChest{owner: owner, at: p.At}
	t.chest.mu.Unlock()
	t.publishChest(prev)
}

// itemAppearFlag is the chest flag's index in 0x5211. Counted from the front:
// client v174 added an Int after it.
const itemAppearFlag = 9

// handleItemAppear adds a chest item (flag 1, inside the window) to the
// pending chest; flag 0 is an ordinary ground drop.
func (t *eventPublisher) handleItemAppear(p *packet.GamePacket) {
	if len(p.Msg) <= itemAppearFlag || p.Msg[2].Type() != packet.MessageElemTypeBin || fmt.Sprint(p.Msg[itemAppearFlag].Data()) != "1" {
		return
	}
	bin := p.Msg[2].Data().([]byte)
	if len(bin) < 40 {
		return
	}
	cls := binary.LittleEndian.Uint32(bin[4:])
	count := binary.LittleEndian.Uint32(bin[36:])
	if count == 0 { // cheques carry no count
		count = 1
	}
	t.chest.mu.Lock()
	defer t.chest.mu.Unlock()
	c := t.chest.pending
	if c == nil || p.At.Sub(c.at) > chestWindow {
		return
	}
	c.items = append(c.items, event.ChestItem{ItemClass: cls, Count: count, Enchant: itemAppearEnchant(p)})
}

// itemAppearEnchant is a scroll's enchant id from the option string between
// the item bin and the flag; 0 when there is none.
func itemAppearEnchant(p *packet.GamePacket) uint32 {
	for _, e := range p.Msg[3:itemAppearFlag] {
		if s, ok := e.Data().(string); ok {
			prefix, suffix := packet.ParseOptionInfo(s)
			return max(prefix, suffix)
		}
	}
	return 0
}

// partySnapshot copies the state for publishing; the caller holds chest.mu.
func partySnapshot(at time.Time, s *event.EventPartyChest) *event.EventPartyChest {
	cp := *s
	cp.Members = append([]string(nil), s.Members...)
	cp.Items = append([]event.PartyChestItem(nil), s.Items...)
	cp.At = at.Unix()
	return &cp
}

// handlePartyLootStart handles 0xAFF5; a new one replaces the previous state.
func (t *eventPublisher) handlePartyLootStart(p *packet.GamePacket) {
	n64, ok := msgNum(p, 1)
	if !ok || n64 > uint64(len(p.Msg)) {
		return
	}
	n := int(n64)
	members := make([]string, 0, n)
	for i := 0; i < n; i++ {
		v, ok := msgNum(p, 2+i)
		if !ok {
			return
		}
		members = append(members, strconv.FormatUint(v, 10))
	}
	m64, ok := msgNum(p, 2+n)
	if !ok || m64 > uint64(len(p.Msg)) {
		return
	}
	items := make([]event.PartyChestItem, 0, m64)
	for i := 0; i < int(m64); i++ {
		s, ok := msgString(p, 3+n+2*i)
		cnt, ok2 := msgNum(p, 4+n+2*i)
		if !ok || !ok2 {
			return
		}
		cls, ok := parseItemClass(s)
		if !ok {
			return
		}
		items = append(items, event.PartyChestItem{ItemClass: cls, Count: uint32(cnt)})
	}
	st := &event.EventPartyChest{
		EventBase: event.EventBase{EventId: event.EventIdPartyChest, Id: strconv.FormatUint(p.Id, 10)},
		Members:   members,
		Items:     items,
	}
	t.chest.mu.Lock()
	t.chest.party = st
	cp := partySnapshot(p.At, st)
	t.chest.mu.Unlock()
	t.publish(cp)
}

// parseItemClass reads the digits after "id:" in "id:5100310[ attrs]".
func parseItemClass(s string) (uint32, bool) {
	if !strings.HasPrefix(s, "id:") {
		return 0, false
	}
	s = s[3:]
	if i := strings.IndexByte(s, ' '); i >= 0 {
		s = s[:i]
	}
	v, err := strconv.ParseUint(s, 10, 32)
	return uint32(v), err == nil
}

// handlePartyLootResult handles 0xAFFA subtype 1: (1, 2, seq, winner, item).
func (t *eventPublisher) handlePartyLootResult(p *packet.GamePacket) {
	if sub, ok := msgNum(p, 0); !ok || sub != 1 {
		return
	}
	seq, ok := msgNum(p, 2)
	winner, ok2 := msgString(p, 3)
	if !ok || !ok2 {
		return
	}
	t.chest.mu.Lock()
	st := t.chest.party
	if st == nil || seq >= uint64(len(st.Items)) {
		t.chest.mu.Unlock()
		return
	}
	st.Items[seq].Winner = winner
	all := true
	for _, it := range st.Items {
		all = all && it.Winner != ""
	}
	if all {
		st.Done = true
	}
	cp := partySnapshot(p.At, st)
	t.chest.mu.Unlock()
	t.publish(cp)
}

// endPartyChest closes the party chest when its owner warps away, so late
// 0xAFFA broadcasts after leaving the dungeon are not applied to it.
func (t *eventPublisher) endPartyChest(ownerEid uint64) {
	t.chest.mu.Lock()
	defer t.chest.mu.Unlock()
	if st := t.chest.party; st != nil && st.Id == strconv.FormatUint(ownerEid, 10) {
		t.chest.party = nil
	}
}

// handlePartyLootOwn handles 0xAFF6: the share list that ends the party chest.
func (t *eventPublisher) handlePartyLootOwn(p *packet.GamePacket) {
	t.chest.mu.Lock()
	st := t.chest.party
	if st == nil || st.Done {
		t.chest.mu.Unlock()
		return
	}
	st.Done = true
	cp := partySnapshot(p.At, st)
	t.chest.mu.Unlock()
	t.publish(cp)
}
