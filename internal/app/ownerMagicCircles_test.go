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
	if p.magicSets == nil {
		t.Fatal("a channel change dropped the sets")
	}
	p.switchReader(nil, "replay", true)
	if p.magicSets != nil {
		t.Fatal("a replay kept the live sets")
	}
}
