package app

import (
	"encoding/binary"
	"fmt"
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

func TestExtraSets_CarryTheNamesOfTheLogin(t *testing.T) {
	p := extraPublisher(setNo(-1))
	p.ctx = t.Context()
	names := func() string {
		var out []string
		for _, s := range p.extraSetsEventLocked(1).Sets {
			out = append(out, s.Name)
		}
		return strings.Join(out, ",")
	}
	const xml = `<aess><aesTab index="0" name="雙刀"/><aesTab index="2" name="神劍"/></aess>`
	p.handleClientOption(clientOptionPacket(extraOwner+1, 50, xml))
	if got := names(); got != ",," {
		t.Fatalf("another character's names were used: %s", got)
	}
	// No mcsetlist here: the names do not depend on it.
	p.pendingEvents = nil
	p.handleClientOption(clientOptionPacket(extraOwner, 60, xml))
	if got := names(); got != "雙刀,,神劍" {
		t.Fatalf("names=%s", got)
	}
	if n := len(extraSetsEvents(p)); n != 1 {
		t.Fatalf("%d events, want 1", n)
	}
	p.switchReader(nil, "channel_switch", true)
	if p.extraSetNames == nil {
		t.Fatal("a channel change dropped the names")
	}
	p.switchReader(nil, "replay", true)
	if p.extraSetNames != nil {
		t.Fatal("a replay kept the live names")
	}
}
