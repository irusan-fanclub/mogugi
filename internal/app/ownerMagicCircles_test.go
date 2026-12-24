package app

import (
	"bytes"
	"compress/zlib"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"testing"
	"time"
	"unicode/utf16"

	"github.com/mickey9910326/mogugi/lib/packet"
)

func magicSetsPacket(owner uint64, at int64, id0 string) *packet.GamePacket {
	return clientOptionPacket(owner, at, fmt.Sprintf(`<client_options><mcsetlist id0="%s" id1="0|0|0" id2="0|0|0" id3="0|0|0"/></client_options>`, id0))
}

func clientOptionPacket(owner uint64, at int64, xml string) *packet.GamePacket {
	var raw, packed bytes.Buffer
	_ = binary.Write(&raw, binary.LittleEndian, utf16.Encode([]rune(xml)))
	z := zlib.NewWriter(&packed)
	_, _ = z.Write(raw.Bytes())
	_ = z.Close()
	return &packet.GamePacket{At: time.Unix(at, 0), Op: packet.OpcodeClientOption, Msg: packet.Message{
		packet.NewMessageElemLong(owner),
		packet.NewMessageElemString(fmt.Sprintf("%d;%s", raw.Len(), hex.EncodeToString(packed.Bytes()))),
	}}
}

func magicItem(eid uint64, ability int) packet.InventoryItem {
	return packet.InventoryItem{EID: eid, ItemID: packet.MagicCircleItemID, Pocket: 2,
		Metadata: fmt.Sprintf("MKNAME:s:製作者;MCAID:2:%d;MCELV:2:10;LSOW:s:持有者;", ability)}
}

func magicJSON(t *testing.T, p *eventPublisher) string {
	t.Helper()
	b, err := json.Marshal(p.ownerMagicCirclesLocked())
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

const emptySets = `[null,null,null],[null,null,null],[null,null,null]`

func TestOwnerMagicCircles(t *testing.T) {
	p := newTestPublisher()
	own := ownCharacterIdBase + 5
	p.ownerId = own
	p.setOwnerItemsLocked([]packet.InventoryItem{magicItem(0x11, 274),
		{EID: 0x21, ItemID: 40005, Pocket: 2, Metadata: "MCAID:2:1;MCELV:2:1;"}})
	if got := magicJSON(t, p); got != "null" {
		t.Fatalf("login not seen: %s", got)
	}
	p.handleClientOption(magicSetsPacket(own+1, 50, "11|0|0"))
	if got := magicJSON(t, p); got != "null" {
		t.Fatalf("another character's sets were used: %s", got)
	}

	// 0x21 is a sword and 0x99 is not carried: both are set but unreadable.
	p.pendingEvents = nil
	p.handleClientOption(magicSetsPacket(own, 60, "11|21|99"))
	want := `{"at":60,"sets":[[{"ability":274,"level":10},{"ability":0,"level":0},{"ability":0,"level":0}],` + emptySets + `]}`
	if got := magicJSON(t, p); got != want {
		t.Fatalf("got\n%s\nwant\n%s", got, want)
	}
	if n := len(ownerEquipmentEvents(p)); n != 1 {
		t.Fatalf("%d events, want 1", n)
	}
	// Picking up the missing circle fills its cell.
	if !p.applyOwnerItemLocked(magicItem(0x99, 275)) {
		t.Fatal("a new magic circle reported no change")
	}
	if c := p.ownerMagicCirclesLocked().Sets[0][2]; c.Ability != 275 {
		t.Fatalf("cell=%+v", c)
	}

	bad := magicSetsPacket(own, 70, "11|0|0")
	bad.Msg = bad.Msg[:1]
	p.handleClientOption(bad)
	if got := magicJSON(t, p); got != "null" {
		t.Fatalf("an unreadable login kept the old sets: %s", got)
	}
}

func TestOwnerMagicCirclesKeptOnChannelChange(t *testing.T) {
	p := newTestPublisher()
	p.ctx = t.Context()
	p.setOwnerCharacter(ownCharacterIdBase+5, "甲")
	p.handleClientOption(magicSetsPacket(ownCharacterIdBase+5, 60, "11|0|0"))
	p.switchReader(nil, "channel_switch", true)
	if p.clientOptions[ownCharacterIdBase+5].circles == nil {
		t.Fatal("a channel change dropped the sets")
	}
	p.switchReader(nil, "replay", true)
	if len(p.clientOptions) != 0 {
		t.Fatal("a replay kept the live sets")
	}
}

// The same character logs in again without a new 0x5BEB.
func TestClientOptionsKeptForEachCharacter(t *testing.T) {
	const a, b = ownCharacterIdBase + 5, ownCharacterIdBase + 6
	p := newTestPublisher()
	p.ctx = t.Context()
	login := func(id uint64, items ...packet.InventoryItem) {
		p.setOwnerCharacter(id, fmt.Sprint(id))
		p.setOwnerItemsLocked(append(items, extraSwitchItem(900, 2000)))
	}
	options := func(id uint64, at int64, eid string, lock int) {
		p.handleClientOption(clientOptionPacket(id, at,
			fmt.Sprintf(`<mcsetlist id0="%s|0|0"/><aess><aesTab index="0" lock="%d" echo="1"/></aess>`, eid, lock)))
	}
	check := func(when, circles string, at int64, lock int) {
		t.Helper()
		if got := magicJSON(t, p); got != circles {
			t.Errorf("%s: circles %s", when, got)
		}
		e := p.extraSetsEventLocked(1)
		got := -1
		if s := e.Sets[0].Swap; s != nil {
			got = *s
		}
		p.snapshot.at = 1
		readAt := int64(0)
		if ticks := p.ownerReadsLocked(1).Ticks; ticks != nil {
			readAt = ticks.At
		}
		if readAt != at || got != lock {
			t.Errorf("%s: at %d, ticks %d", when, readAt, got)
		}
	}
	first := func(at int64, ability int) string {
		return fmt.Sprintf(`{"at":%d,"sets":[[{"ability":%d,"level":%d},null,null],%s]}`, at, ability, min(ability, 10), emptySets)
	}

	login(a, magicItem(0x11, 274))
	check("not read", "null", 0, -1)
	options(a, 50, "11", 96)
	login(b, magicItem(0x11, 274))
	check("another character", "null", 0, -1)
	options(b, 60, "11", 7)
	login(a) // the circle is gone: set, but not readable
	check("back again", first(50, 0), 50, 96)

	p.switchReader(nil, "replay", true)
	login(a, magicItem(0x11, 274))
	check("a replay reads the live ones", "null", 0, -1)
	options(a, 10, "11", 1)
	p.switchReader(nil, "replay", true) // another one
	login(a, magicItem(0x11, 274))
	check("the replay before", "null", 0, -1)
	options(a, 20, "11", 2)
	p.switchReader(nil, "live", true)
	login(a, magicItem(0x11, 274))
	check("live again", first(50, 274), 50, 96)
	p.switchReader(nil, "reconnect", true)
	login(a, magicItem(0x11, 274))
	check("connected again", first(50, 274), 50, 96)
	options(a, 70, "11", 511)
	check("a new one", first(70, 274), 70, 511)
}
