package app

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/mickey9910326/mogugi/lib/event"
	"github.com/mickey9910326/mogugi/lib/packet"
)

func lastReads(t *testing.T, p *eventPublisher) string {
	t.Helper()
	out := "none"
	for _, e := range p.pendingEvents {
		if r, ok := e.(*event.EventOwnerReads); ok {
			b, err := json.Marshal([]*event.ReadState{r.Character, r.ExtraSets, r.Ticks, r.Circles, r.Farm})
			if err != nil {
				t.Fatal(err)
			}
			out = string(b)
			if r.Replay {
				out += " replay"
			}
		}
	}
	return strings.ReplaceAll(out, `"`, "")
}

func readsSnapshot(t *testing.T, at int64) *packet.GamePacket {
	p := giantSnapshotPacket(t)
	p.At = time.Unix(at, 0)
	return p
}

// The tw166 fixture has the set in use elsewhere, so its extra sets are unreadable.
func TestOwnerReads(t *testing.T) {
	withTestItemDB(t)
	withFarmDataDir(t)
	p := newTestPublisher()
	p.ctx = t.Context()
	check := func(when, want string) {
		t.Helper()
		if got := lastReads(t, p); got != want {
			t.Errorf("%s: %s, want %s", when, got, want)
		}
	}
	p.handleClientOption(clientOptionPacket(giantOwnerId+1, 5, `<mcsetlist id0="0|0|0"/>`))
	check("before a snapshot", "none")
	p.handleChannelCharacterInfo(readsSnapshot(t, 10))
	check("only a channel change", `[{at:10},{at:10,failed:true},null,null,null]`)

	p.handleClientOption(clientOptionPacket(giantOwnerId, 20, `<client_options/>`))
	check("settings without circles", `[{at:10},{at:10,failed:true},{at:20},{at:20,failed:true},null]`)
	bad := clientOptionPacket(giantOwnerId, 25, ``)
	bad.Msg = bad.Msg[:1]
	p.handleClientOption(bad)
	check("unreadable settings", `[{at:10},{at:10,failed:true},{at:25,failed:true},{at:25,failed:true},null]`)
	p.handleClientOption(magicSetsPacket(giantOwnerId, 30, "0|0|0"))

	badFarm := func(owner uint64) *packet.GamePacket {
		f := farmPacket(giantOwnerId, owner, 40, 57)
		f.Msg = f.Msg[:len(f.Msg)-1]
		return f
	}
	p.handlePrivateFarm(badFarm(giantOwnerId + 1))
	check("another player's farm", `[{at:10},{at:10,failed:true},{at:30},{at:30},null]`)
	p.handlePrivateFarm(badFarm(giantOwnerId))
	check("unreadable farm", `[{at:10},{at:10,failed:true},{at:30},{at:30},{at:0,failed:true}]`)
	p.handlePrivateFarm(farmPacket(giantOwnerId, giantOwnerId, 50, 57))
	const all = `[{at:10},{at:10,failed:true},{at:30},{at:30},{at:50}]`
	check("farm", all)
	p.handlePrivateFarm(badFarm(giantOwnerId))
	check("unreadable farm after a good one", `[{at:10},{at:10,failed:true},{at:30},{at:30},{at:50,failed:true}]`)

	p.pendingEvents = nil
	p.pendingEvents = p.ownerStateLocked(1)
	check("new client", `[{at:10},{at:10,failed:true},{at:30},{at:30},{at:50,failed:true}]`)

	p.SetReadOnly(true)
	p.switchReader(nil, "replay", true)
	p.pendingEvents = nil
	p.handleChannelCharacterInfo(readsSnapshot(t, 5))
	check("replay", `[{at:5},{at:5,failed:true},null,null,null] replay`)
	p.SetReadOnly(false)
	p.switchReader(nil, "live", true)
	p.handleChannelCharacterInfo(readsSnapshot(t, 60))
	check("live again", `[{at:60},{at:60,failed:true},{at:30},{at:30},{at:50}]`)

	p.setOwnerCharacter(giantOwnerId+1, "別人")
	p.setOwnerItemsLocked([]packet.InventoryItem{{EID: 1, ItemID: 2, Pocket: 8}})
	p.noteSnapshot(&packet.EntitySnapshot{Id: giantOwnerId + 1, Name: "別人"}, 70)
	check("another character", `[{at:70},{at:70},{at:5},{at:5},null]`)
}

func TestOwnerReads_UnreadableSnapshot(t *testing.T) {
	const own = ownCharacterIdBase + 5
	for name, c := range map[string]struct {
		snap packet.EntitySnapshot
		want string
	}{
		"unknown head": {packet.EntitySnapshot{}, `[{at:1,failed:true},null,null,null,null]`},
		"no name":      {packet.EntitySnapshot{Id: own}, `[{at:1,failed:true},null,null,null,null]`},
		"no items":     {packet.EntitySnapshot{Id: own, Name: "甲"}, `[{at:1,failed:true},null,null,null,null]`},
		"a pet":        {packet.EntitySnapshot{Id: ownCharacterIdBase + ownCharacterIdBlockSize + 5}, "none"},
	} {
		p := newTestPublisher()
		p.noteSnapshot(&c.snap, 1)
		if got := lastReads(t, p); got != c.want {
			t.Errorf("%s: %s, want %s", name, got, c.want)
		}
	}
}

func TestOwnerReads_ExtraSetsFailed(t *testing.T) {
	for _, c := range []struct {
		name   string
		p      *eventPublisher
		failed bool
	}{
		{"read", extraPublisher(setNo(-1)), false},
		{"set in use unread", extraPublisher(nil), true},
		{"two tools for one set", extraPublisher(setNo(0), extraSwitchItem(903, 2000)), true},
	} {
		c.p.snapshot.at = 1
		if got := c.p.ownerReadsLocked(1).ExtraSets.Failed; got != c.failed {
			t.Errorf("%s: failed = %v", c.name, got)
		}
	}
	p := newTestPublisher()
	p.setOwnerItemsLocked([]packet.InventoryItem{{EID: 1, ItemID: 2, Pocket: 8}})
	p.snapshot.at = 1
	if p.ownerReadsLocked(1).ExtraSets.Failed {
		t.Error("a character without sets")
	}
}
