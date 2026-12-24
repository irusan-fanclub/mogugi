package app

import (
	"encoding/binary"
	"fmt"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/mickey9910326/mogugi/lib/event"
	"github.com/mickey9910326/mogugi/lib/packet"
)

const extraOwner = ownCharacterIdBase + 5

// extraSwitchItem is the switch item of the set whose first pocket is link.
func extraSwitchItem(eid uint64, link uint32) packet.InventoryItem {
	return packet.InventoryItem{EID: eid, ItemID: packet.ExtraSetItemID, Pocket: 3000, ExtraSetPocket: link}
}

// extraPublisher has three sets: number 0 is pockets 2009+, 1 is 2000+, 2 is 2018+.
func extraPublisher(active *int32, items ...packet.InventoryItem) *eventPublisher {
	p := newTestPublisher()
	p.ownerId = extraOwner
	p.setOwnerItemsLocked(append([]packet.InventoryItem{
		extraSwitchItem(900, 2009), extraSwitchItem(901, 2000), extraSwitchItem(902, 2018),
	}, items...))
	p.ownerExtraSet = active
	return p
}

func setNo(n int32) *int32 { return &n }

func extraSetsEvents(p *eventPublisher) []*event.EventOwnerExtraSets {
	var out []*event.EventOwnerExtraSets
	for _, e := range p.pendingEvents {
		if oe, ok := e.(*event.EventOwnerExtraSets); ok {
			out = append(out, oe)
		}
	}
	return out
}

// extraText is "active|number:slot=item,..." for each set.
func extraText(e *event.EventOwnerExtraSets) string {
	out := "unread"
	if e.Active != nil {
		out = fmt.Sprint(*e.Active)
	}
	for _, s := range e.Sets {
		var cells []string
		for _, it := range s.Items {
			cells = append(cells, fmt.Sprintf("%d=%d", it.Slot, it.Item.(IndexItem).ID))
		}
		out += fmt.Sprintf("|%d:%s", s.Index, strings.Join(cells, ","))
	}
	return out
}

func lastExtraText(t *testing.T, p *eventPublisher) string {
	t.Helper()
	evs := extraSetsEvents(p)
	if len(evs) == 0 {
		t.Fatal("no extra set event")
	}
	return extraText(evs[len(evs)-1])
}

func TestExtraSets_NumbersFollowTheSwitchItems(t *testing.T) {
	gloves := packet.InventoryItem{EID: 1, ItemID: 101, Pocket: 2001}
	sword := packet.InventoryItem{EID: 2, ItemID: 102, Pocket: 2014}
	locked := packet.InventoryItem{EID: 3, ItemID: 103, Pocket: 2027} // its set has no switch item
	for _, c := range []struct {
		name   string
		active *int32
		want   string
	}{
		{"in use", setNo(1), "1|0:5=102|1:1=101|2:"},
		{"off", setNo(-1), "-1|0:5=102|1:1=101|2:"},
		{"not read", nil, "unread|0:5=102|1:1=101|2:"},
		{"a number without a switch item", setNo(3), "unread|0:5=102|1:1=101|2:"},
	} {
		t.Run(c.name, func(t *testing.T) {
			p := extraPublisher(c.active, gloves, sword, locked)
			if got := extraText(p.extraSetsEventLocked(1)); got != c.want {
				t.Errorf("got %s, want %s", got, c.want)
			}
		})
	}
}

func TestExtraSets_UnreadableSwitchItems(t *testing.T) {
	for name, link := range map[string]uint32{"none": 0, "mid set": 2003, "past the end": 2180, "used twice": 2000} {
		p := extraPublisher(setNo(0), packet.InventoryItem{EID: 1, ItemID: 101, Pocket: 2001}, extraSwitchItem(903, link))
		if got := extraText(p.extraSetsEventLocked(1)); got != "unread" {
			t.Errorf("%s: got %s, want nothing", name, got)
		}
	}
}

// recordPacket is a 0x59E0 with one minimal item record.
func recordPacket(at time.Time, eid uint64, itemID, pocket uint32) *packet.GamePacket {
	return &packet.GamePacket{At: at, Op: packet.OpcodeItemAdd, Id: extraOwner, Msg: itemEntry(eid, itemID, pocket)}
}

func removePacket(at time.Time, eid uint64, pocket uint32) *packet.GamePacket {
	return &packet.GamePacket{At: at, Op: packet.OpcodeItemRemove, Id: extraOwner,
		Msg: packet.Message{packet.NewMessageElemLong(eid), packet.NewMessageElemInt(pocket)}}
}

func switchPacket(at time.Time, id uint64, elems ...uint32) *packet.GamePacket {
	msg := packet.Message{packet.NewMessageElemByte(0)}
	if len(elems) == 2 {
		msg = packet.Message{packet.NewMessageElemByte(1), packet.NewMessageElemInt(elems[0]),
			packet.NewMessageElemByte(1), packet.NewMessageElemInt(elems[1])}
	}
	return &packet.GamePacket{At: at, Op: packet.OpcodeExtraSetSwitchR, Id: id, Msg: msg}
}

func TestExtraSets_SwitchThereAndOff(t *testing.T) {
	// Own gloves 101 worn, 102 in set 1.
	p := extraPublisher(setNo(-1),
		packet.InventoryItem{EID: 1, ItemID: 101, Pocket: 6}, packet.InventoryItem{EID: 2, ItemID: 102, Pocket: 2001})
	at := time.Now()
	swap := func(wornEID uint64, wornID uint32, setEID uint64, setID uint32) {
		p.handlePacket(removePacket(at, wornEID, 6))
		p.handlePacket(removePacket(at, setEID, 2001))
		p.handlePacket(recordPacket(at, wornEID, wornID, 2001))
		p.handlePacket(recordPacket(at, setEID, setID, 6))
	}
	swap(1, 101, 2, 102)
	if n := len(extraSetsEvents(p)); n != 0 {
		t.Fatalf("%d events before the switch was confirmed", n)
	}
	p.handlePacket(switchPacket(at, extraOwner, 1, 0xFFFFFFFF))
	if got := lastExtraText(t, p); got != "1|0:|1:1=101|2:" {
		t.Errorf("after the switch: %s", got)
	}
	if worn := p.ownerEquipmentLocked(); len(worn) != 1 || worn[0].ItemID != 102 {
		t.Errorf("worn = %+v", worn)
	}

	p.handlePacket(switchPacket(at, extraOwner))                  // refused
	p.handlePacket(switchPacket(at, 77, 2, 1))                    // somebody else
	p.handlePacket(switchPacket(at, extraOwner, 40, 1))           // not a set
	p.handlePacket(recordPacket(at.Add(time.Minute), 50, 500, 2)) // unrelated
	if n := len(extraSetsEvents(p)); n != 1 {
		t.Fatalf("%d events, want 1", n)
	}

	at = at.Add(2 * time.Minute)
	swap(2, 102, 1, 101)
	p.handlePacket(switchPacket(at, extraOwner, 1, 1))
	if got := lastExtraText(t, p); got != "-1|0:|1:1=102|2:" {
		t.Errorf("after turning it off: %s", got)
	}
}

func TestExtraSets_EmptySetInUseIsSent(t *testing.T) {
	p := extraPublisher(setNo(0))
	p.handleExtraSetSwitch(switchPacket(time.Now(), extraOwner, 2, 0))
	if got := lastExtraText(t, p); got != "2|0:|1:|2:" {
		t.Errorf("got %s", got)
	}
	if s := extraSetsEvents(p)[0].Sets[2]; s.Items == nil {
		t.Error("an empty set must be [], not null")
	}
}

func TestExtraSets_MovesByHandSettle(t *testing.T) {
	p := extraPublisher(setNo(0), packet.InventoryItem{EID: 1, ItemID: 101, Pocket: 2001})
	at := time.Now()
	p.handlePacket(moveItemPacket(at, 1, 2001, 2))
	p.handlePacket(recordPacket(at.Add(100*time.Millisecond), 50, 500, 2))
	if n := len(extraSetsEvents(p)); n != 0 {
		t.Fatalf("%d events while moving", n)
	}
	p.handlePacket(recordPacket(at.Add(time.Second), 51, 501, 2))
	if got := lastExtraText(t, p); got != "0|0:|1:|2:" {
		t.Errorf("got %s", got)
	}
	p.handlePacket(removePacket(at.Add(2*time.Second), 900, 2)) // wrong pocket: ignored
	if len(p.extraSetPocketsLocked()) != 3 {
		t.Error("a removal from another pocket took the item")
	}
}

func moveItemPacket(at time.Time, eid uint64, from, to uint32) *packet.GamePacket {
	return &packet.GamePacket{At: at, Op: packet.OpcodeItemMove, Id: extraOwner, Msg: packet.Message{
		packet.NewMessageElemLong(eid), packet.NewMessageElemInt(from), packet.NewMessageElemInt(to),
		packet.NewMessageElemByte(2), packet.NewMessageElemByte(0), packet.NewMessageElemByte(0),
	}}
}

// A snapshot that lacks the set in use must not keep the one from before.
func TestExtraSets_LoginReplacesEverything(t *testing.T) {
	p := extraPublisher(setNo(1), packet.InventoryItem{EID: 1, ItemID: 101, Pocket: 2001})
	p.ownerName = "我的角色"
	p.publishExtraSets(1)

	ext := make([]byte, 144)
	binary.LittleEndian.PutUint32(ext[12:], 2009)
	tool := append(itemEntry(700, packet.ExtraSetItemID, 3000), packet.NewMessageElemBin(ext))
	p.handleChannelCharacterInfo(ownSnapshotPacket(extraOwner, tool, itemEntry(1, 101, 2010)))
	if got := lastExtraText(t, p); got != "unread|0:1=101" {
		t.Errorf("got %s", got)
	}

	p.setOwnerCharacter(extraOwner+1, "別人")
	if p.ownerExtraSet != nil || p.lastExtraSets != nil {
		t.Error("another character keeps the sets")
	}
	n := len(extraSetsEvents(p))
	p.publishExtraSets(2)
	if len(extraSetsEvents(p)) != n {
		t.Error("published without items")
	}
}

func TestExtraSets_NewClientGetsThem(t *testing.T) {
	p := extraPublisher(setNo(1))
	for _, e := range p.ownerStateLocked(1) {
		if x, ok := e.(*event.EventOwnerExtraSets); ok {
			if got := extraText(x); got != "1|0:|1:|2:" {
				t.Errorf("got %s", got)
			}
			return
		}
	}
	t.Error("not in the initial batch")
}

func TestExtraSets_CarryTheTicksOfTheLogin(t *testing.T) {
	p := extraPublisher(setNo(-1))
	p.ctx = t.Context()
	ticks := func() string {
		var out []string
		for _, s := range p.extraSetsEventLocked(1).Sets {
			if s.Swap == nil {
				out = append(out, "")
				continue
			}
			out = append(out, strconv.Itoa(*s.Swap))
		}
		return strings.Join(out, ",")
	}
	const xml = `<aess><aesTab index="0" lock="96"/><aesTab index="2" lock="1"/></aess>`
	p.handleClientOption(clientOptionPacket(extraOwner+1, 50, xml))
	if got := ticks(); got != ",," {
		t.Fatalf("another character's ticks were used: %s", got)
	}
	// No mcsetlist here: the ticks do not depend on it.
	p.pendingEvents = nil
	p.handleClientOption(clientOptionPacket(extraOwner, 60, xml))
	if got := ticks(); got != "96,,1" {
		t.Fatalf("ticks=%s", got)
	}
	if n := len(extraSetsEvents(p)); n != 1 {
		t.Fatalf("%d events, want 1", n)
	}
	p.switchReader(nil, "channel_switch", true)
	if p.clientOptions[extraOwner].extraSets == nil {
		t.Fatal("a channel change dropped the ticks")
	}
	p.switchReader(nil, "replay", true)
	if len(p.clientOptions) != 0 {
		t.Fatal("a replay kept the live ticks")
	}
}

func TestExtraSets_CarryTheTicks(t *testing.T) {
	p := extraPublisher(setNo(-1))
	p.handleClientOption(clientOptionPacket(extraOwner, 60, `<aess><aesTab index="1" lock="65535" echo="4"/></aess>`))
	sets := p.extraSetsEventLocked(1).Sets
	if sets[0].Swap != nil || sets[0].EchoSwap != nil {
		t.Error("ticks that were not read")
	}
	if s := sets[1]; s.Swap == nil || *s.Swap != 511 || s.EchoSwap == nil || *s.EchoSwap != 4 {
		t.Errorf("set 1: %+v", s)
	}
}

// Echo stones follow the number in the game, not the pockets of the set.
func TestExtraSets_EchoStones(t *testing.T) {
	p := extraPublisher(setNo(-1),
		packet.InventoryItem{EID: 1, ItemID: 71, Pocket: 64}, packet.InventoryItem{EID: 2, ItemID: 72, Pocket: 3102},
		packet.InventoryItem{EID: 3, ItemID: 73, Pocket: 3103}, packet.InventoryItem{EID: 4, ItemID: 74, Pocket: 3109})
	stones := func(e *event.EventOwnerExtraSets) string {
		out := ""
		for _, s := range e.Sets {
			for _, it := range s.EchoStones {
				out += fmt.Sprintf("%d.%d=%d ", s.Index, it.Slot, it.Item.(IndexItem).ID)
			}
		}
		return out
	}
	if got := stones(p.extraSetsEventLocked(1)); got != "0.2=72 1.0=73 " {
		t.Fatalf("got %s", got)
	}
	at := time.Now()
	p.handlePacket(removePacket(at, 1, 64))
	p.handlePacket(removePacket(at, 2, 3102))
	p.handlePacket(recordPacket(at, 1, 71, 3102))
	p.handlePacket(recordPacket(at, 2, 72, 64))
	p.handlePacket(switchPacket(at, extraOwner, 0, 0xFFFFFFFF))
	evs := extraSetsEvents(p)
	if got := stones(evs[len(evs)-1]); got != "0.2=71 1.0=73 " {
		t.Errorf("after the switch: %s", got)
	}
	if s := evs[len(evs)-1].Sets[2]; s.EchoStones == nil {
		t.Error("a set without stones must be [], not null")
	}
}

// titlesPacket is a 0x21208 of set, first title, second title.
func titlesPacket(at time.Time, id uint64, sets ...[3]uint32) *packet.GamePacket {
	msg := packet.Message{packet.NewMessageElemByte(1), packet.NewMessageElemShort(uint16(2 * len(sets)))}
	for _, s := range sets {
		for i, key := range []string{"MCAET1_", "MCAET2_"} {
			msg = append(msg, packet.NewMessageElemByte(1), packet.NewMessageElemString(key+fmt.Sprint(s[0])),
				packet.NewMessageElemByte(3), packet.NewMessageElemInt(s[1+i]))
		}
	}
	return &packet.GamePacket{At: at, Op: packet.OpcodePropertyUpdate, Id: id, Msg: msg}
}

// titlesText is "own|set 0|set 1|set 2"; "-" = none of its own, "?" = not known.
func titlesText(e *event.EventOwnerExtraSets) string {
	text := func(s *event.ExtraSetTitles) string {
		switch {
		case s == nil:
			return "?"
		case s.TitleId == nil && s.OptionTitleId == nil:
			return "-"
		}
		return fmt.Sprintf("%d,%d", *s.TitleId, *s.OptionTitleId)
	}
	out := text(e.OwnTitles)
	for _, s := range e.Sets {
		out += "|" + text(s.Titles)
	}
	return out
}

func TestExtraSets_Titles(t *testing.T) {
	at := time.Now()
	if got := titlesText(extraPublisher(setNo(-1)).extraSetsEventLocked(1)); got != "?|?|?|?" {
		t.Errorf("before the list: %s", got)
	}
	setup := func(active int32, worn packet.OwnerTitles, sets ...[3]uint32) *eventPublisher {
		p := extraPublisher(setNo(active))
		p.ownerProfile = &packet.OwnerProfile{Titles: &worn}
		p.handlePacket(titlesPacket(at, extraOwner+1, [3]uint32{2, 9, 9})) // somebody else
		p.handlePacket(titlesPacket(at, extraOwner, sets...))
		return p
	}
	check := func(p *eventPublisher, want string) {
		t.Helper()
		if got := titlesText(p.extraSetsEventLocked(1)); got != want {
			t.Errorf("got %s, want %s", got, want)
		}
	}
	equip := func(p *eventPublisher, first, second uint32) {
		p.handlePacket(equipTitlePacket(extraOwner, first, second))
	}

	p := setup(-1, packet.OwnerTitles{TitleId: 1, OptionTitleId: 2}, [3]uint32{0, 0, 5}, [3]uint32{1, 0, 0})
	check(p, "?|0,5|-|-") // set 2 was not in the list
	at = at.Add(time.Minute)
	equip(p, 0, 5)
	p.handlePacket(titlesPacket(at, extraOwner, [3]uint32{0, 1, 2}))
	p.handlePacket(switchPacket(at, extraOwner, 0, 0xFFFFFFFF))
	check(p, "1,2|0,5|-|-")

	// To a set without titles: the own ones come back, nothing is stored.
	at = at.Add(time.Minute)
	p.handlePacket(titlesPacket(at, extraOwner, [3]uint32{0, 0, 5}))
	equip(p, 1, 2)
	p.handlePacket(switchPacket(at, extraOwner, 1, 0))
	check(p, "1,2|0,5|-|-")
	equip(p, 7, 2) // by hand
	check(p, "7,2|0,5|-|-")
	p.handleClientOption(clientOptionPacket(extraOwner, 60, `<aess/>`))
	check(p, "?|0,5|?|-")

	// No titles worn before the switch: stored as 0, but the set has its own.
	p = setup(-1, packet.OwnerTitles{}, [3]uint32{0, 3, 4}, [3]uint32{1, 0, 0})
	at = at.Add(time.Minute)
	equip(p, 3, 4)
	p.handlePacket(titlesPacket(at, extraOwner, [3]uint32{0, 0, 0}))
	p.handlePacket(switchPacket(at, extraOwner, 0, 0xFFFFFFFF))
	check(p, "0,0|3,4|-|-")

	// After a login only: stored 0 can mean both, unless no titles are worn.
	check(setup(0, packet.OwnerTitles{TitleId: 3}, [3]uint32{0, 0, 0}), "?|?|-|-")
	check(setup(0, packet.OwnerTitles{}, [3]uint32{0, 0, 0}), "0,0|-|-|-")
	check(setup(0, packet.OwnerTitles{TitleId: 3}, [3]uint32{0, 8, 0}), "8,0|3,0|-|-")
}

// A channel change sends the titles again, but not who set them.
func TestExtraSets_TitlesAfterAChannelChange(t *testing.T) {
	p := extraPublisher(setNo(-1))
	at := time.Now()
	worn := packet.OwnerTitles{TitleId: 1}
	login := func() {
		p.ownerProfile = &packet.OwnerProfile{Titles: &worn}
		p.handlePacket(titlesPacket(at, extraOwner, [3]uint32{0, 0, 0}))
	}
	login()
	p.handlePacket(switchPacket(at, extraOwner, 0, 0xFFFFFFFF))
	p.dropExtraSetsLocked()
	p.ownerExtraSet = setNo(0)
	login()
	if got := titlesText(p.extraSetsEventLocked(1)); got != "1,0|-|-|-" {
		t.Errorf("got %s", got)
	}
}

// An item that leaves the worn set for good sends no 0x59E0.
func TestOwnerEquipment_WornItemGoneForGood(t *testing.T) {
	p := extraPublisher(setNo(-1),
		packet.InventoryItem{EID: 1, ItemID: 101, Pocket: 14}, packet.InventoryItem{EID: 2, ItemID: 102, Pocket: 6})
	at := time.Now()
	worn := func() string {
		out := ""
		for _, it := range p.ownerEquipmentLocked() {
			out += fmt.Sprintf("%d=%d ", it.Pocket, it.ItemID)
		}
		return out
	}
	p.handlePacket(removePacket(at, 1, 14))
	p.handlePacket(removePacket(at, 2, 6))
	p.handlePacket(recordPacket(at.Add(10*time.Millisecond), 2, 102, 6)) // came back
	if got := worn(); got != "6=102 14=101 " {
		t.Fatalf("too early: %s", got)
	}
	p.handlePacket(recordPacket(at.Add(time.Second), 50, 500, 2))
	if got := worn(); got != "6=102 " {
		t.Errorf("got %s", got)
	}
}
