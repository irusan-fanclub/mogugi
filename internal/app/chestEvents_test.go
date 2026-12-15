package app

import (
	"encoding/binary"
	"fmt"
	"testing"
	"time"

	"github.com/irusan-fanclub/mogugi/lib/event"
	"github.com/irusan-fanclub/mogugi/lib/packet"
)

const chestOwner = uint64(4503599630207674)

var chestT0 = time.UnixMilli(1_793_193_000_000)

func propOpen(at time.Time, op string, xml string) *packet.GamePacket {
	return &packet.GamePacket{At: at, Op: packet.OpcodePropUpdate, Id: 45467833760546819, Msg: packet.Message{
		gmStr(op), packet.NewMessageElemLong(63931478309319), packet.NewMessageElemByte(1),
		gmStr(xml), packet.NewMessageElemFloat(2291.832), packet.NewMessageElemInt(0),
	}}
}

func pmrow(owner uint64) string { return fmt.Sprintf(`<xml PMROW="%d"/>`, owner) }

// itemAppear builds a 0x5211 shaped like the dump: long, byte, bin84, then
// 1 0 0 0 0 0 <flag> 1.
func itemAppear(at time.Time, cls, count uint32, flag uint32) *packet.GamePacket {
	bin := make([]byte, 84)
	binary.LittleEndian.PutUint32(bin[4:], cls)
	binary.LittleEndian.PutUint32(bin[36:], count)
	msg := packet.Message{packet.NewMessageElemLong(22518905222046296), packet.NewMessageElemByte(1), packet.NewMessageElemBin(bin)}
	for _, v := range []uint32{1, 0, 0, 0, 0, 0, flag, 1} {
		msg = append(msg, packet.NewMessageElemInt(v))
	}
	return &packet.GamePacket{At: at, Op: packet.OpcodeItemAppear, Id: 3458764513820540928, Msg: msg}
}

// itemAppearV174 is the client v174 shape: an extra Int sits between the
// flag and the trailing 1, so the flag stays at index 9.
func itemAppearV174(at time.Time, cls, count uint32, flag uint32) *packet.GamePacket {
	p := itemAppear(at, cls, count, flag)
	n := len(p.Msg)
	p.Msg = append(p.Msg[:n-1:n-1], packet.NewMessageElemInt(0), p.Msg[n-1])
	return p
}

func ms(d int) time.Time { return chestT0.Add(time.Duration(d) * time.Millisecond) }

func chestEvents(p *eventPublisher) []*event.EventChestOpened {
	p.Lock()
	defer p.Unlock()
	var out []*event.EventChestOpened
	for _, e := range p.pendingEvents {
		if m, ok := e.(*event.EventChestOpened); ok {
			out = append(out, m)
		}
	}
	return out
}

func partyEvents(p *eventPublisher) []*event.EventPartyChest {
	p.Lock()
	defer p.Unlock()
	var out []*event.EventPartyChest
	for _, e := range p.pendingEvents {
		if m, ok := e.(*event.EventPartyChest); ok {
			out = append(out, m)
		}
	}
	return out
}

// tick is an unrelated packet that lets a pending chest close.
func tick(at time.Time) *packet.GamePacket {
	return &packet.GamePacket{At: at, Op: packet.OpcodeNotice, Msg: packet.Message{}}
}

func wantItems(t *testing.T, got []event.ChestItem, want ...event.ChestItem) {
	t.Helper()
	if fmt.Sprint(got) != fmt.Sprint(want) {
		t.Fatalf("items = %v, want %v", got, want)
	}
}

func TestChestOpenedCollectsFlaggedItems(t *testing.T) {
	p := newEventPublisherForTest(t)
	p.handlePacket(propOpen(ms(0), "open", pmrow(chestOwner)))
	p.handlePacket(itemAppear(ms(0), 5300296, 1, 1))
	p.handlePacket(itemAppear(ms(1), 5100439, 1, 1))
	p.handlePacket(itemAppear(ms(3), 2004, 0, 1))
	if n := len(chestEvents(p)); n != 0 {
		t.Fatalf("published before the window closed: %d", n)
	}
	p.handlePacket(tick(ms(50)))
	evs := chestEvents(p)
	if len(evs) != 1 {
		t.Fatalf("got %d events, want 1", len(evs))
	}
	e := evs[0]
	if e.EventId != event.EventIdChestOpened || e.Id != fmt.Sprint(chestOwner) || e.At != chestT0.Unix() {
		t.Fatalf("base = %+v", e.EventBase)
	}
	wantItems(t, e.Items, event.ChestItem{ItemClass: 5300296, Count: 1}, event.ChestItem{ItemClass: 5100439, Count: 1}, event.ChestItem{ItemClass: 2004, Count: 1})
}

func TestChestOpenedIgnoresUnflaggedDrop(t *testing.T) {
	p := newEventPublisherForTest(t)
	p.handlePacket(propOpen(ms(0), "open", pmrow(chestOwner)))
	p.handlePacket(itemAppear(ms(0), 5300296, 1, 1))
	p.handlePacket(itemAppear(ms(1), 5100439, 1, 1))
	p.handlePacket(itemAppear(ms(2), 777, 1, 0))
	p.handlePacket(itemAppear(ms(3), 2004, 1, 1))
	p.handlePacket(tick(ms(50)))
	evs := chestEvents(p)
	if len(evs) != 1 {
		t.Fatalf("got %d events, want 1", len(evs))
	}
	wantItems(t, evs[0].Items, event.ChestItem{ItemClass: 5300296, Count: 1}, event.ChestItem{ItemClass: 5100439, Count: 1}, event.ChestItem{ItemClass: 2004, Count: 1})
}

func TestChestOpenedV174ItemShape(t *testing.T) {
	p := newEventPublisherForTest(t)
	p.handlePacket(propOpen(ms(0), "open", pmrow(chestOwner)))
	p.handlePacket(itemAppearV174(ms(0), 5300296, 1, 1))
	p.handlePacket(itemAppearV174(ms(1), 777, 1, 0))
	p.handlePacket(itemAppearV174(ms(2), 2004, 1, 1))
	p.handlePacket(tick(ms(50)))
	evs := chestEvents(p)
	if len(evs) != 1 {
		t.Fatalf("got %d events, want 1", len(evs))
	}
	wantItems(t, evs[0].Items, event.ChestItem{ItemClass: 5300296, Count: 1}, event.ChestItem{ItemClass: 2004, Count: 1})
}

// An enchant scroll's 0x5211 carries its enchant in the option string at [6],
// as in the 12/11 喀輪巴斯 capture.
func TestChestOpenedKeepsScrollEnchant(t *testing.T) {
	p := newEventPublisherForTest(t)
	p.handlePacket(propOpen(ms(0), "open", pmrow(chestOwner)))
	suffix := itemAppearV174(ms(0), 62059, 1, 1)
	suffix.Msg[6] = gmStr("ENSFIX:4:31523;TDLM:4:1;")
	prefix := itemAppearV174(ms(1), 62059, 1, 1)
	prefix.Msg[6] = gmStr("ENPFIX:4:20850;TDLM:4:1;")
	p.handlePacket(suffix)
	p.handlePacket(prefix)
	p.handlePacket(itemAppearV174(ms(2), 2004, 1, 1))
	p.handlePacket(tick(ms(50)))
	evs := chestEvents(p)
	if len(evs) != 1 {
		t.Fatalf("got %d events, want 1", len(evs))
	}
	wantItems(t, evs[0].Items,
		event.ChestItem{ItemClass: 62059, Count: 1, Enchant: 31523},
		event.ChestItem{ItemClass: 62059, Count: 1, Enchant: 20850},
		event.ChestItem{ItemClass: 2004, Count: 1})
}

func TestChestOpenedIgnoresOpenWithoutPmrow(t *testing.T) {
	p := newEventPublisherForTest(t)
	p.handlePacket(propOpen(ms(0), "open", `<xml foo="1"/>`))
	p.handlePacket(itemAppear(ms(0), 5300296, 1, 1))
	p.handlePacket(itemAppear(ms(1), 2004, 1, 1))
	p.handlePacket(tick(ms(50)))
	if n := len(chestEvents(p)); n != 0 {
		t.Fatalf("got %d events, want 0", n)
	}
}

func TestChestOpenedTwoChestsApart(t *testing.T) {
	p := newEventPublisherForTest(t)
	p.handlePacket(propOpen(ms(0), "open", pmrow(11)))
	p.handlePacket(itemAppear(ms(1), 5300296, 1, 1))
	p.handlePacket(propOpen(ms(191), "open", pmrow(22)))
	p.handlePacket(itemAppear(ms(192), 5100439, 1, 1))
	p.handlePacket(itemAppear(ms(193), 2004, 1, 1))
	p.handlePacket(tick(ms(300)))
	evs := chestEvents(p)
	if len(evs) != 2 {
		t.Fatalf("got %d events, want 2", len(evs))
	}
	if evs[0].Id != "11" || evs[1].Id != "22" {
		t.Fatalf("owners = %s, %s", evs[0].Id, evs[1].Id)
	}
	wantItems(t, evs[0].Items, event.ChestItem{ItemClass: 5300296, Count: 1})
	wantItems(t, evs[1].Items, event.ChestItem{ItemClass: 5100439, Count: 1}, event.ChestItem{ItemClass: 2004, Count: 1})
}

func TestChestOpenedEmptyAndLateItem(t *testing.T) {
	p := newEventPublisherForTest(t)
	p.handlePacket(propOpen(ms(0), "open", pmrow(11)))
	p.handlePacket(itemAppear(ms(20), 5300296, 1, 1)) // outside the 10 ms window
	p.handlePacket(tick(ms(100)))
	if n := len(chestEvents(p)); n != 0 {
		t.Fatalf("got %d events, want 0", n)
	}
}

func lootStart(at time.Time, items ...any) *packet.GamePacket {
	msg := packet.Message{packet.NewMessageElemInt(180), packet.NewMessageElemInt(2),
		packet.NewMessageElemLong(1), packet.NewMessageElemLong(chestOwner), packet.NewMessageElemInt(uint32(len(items) / 2))}
	for i := 0; i < len(items); i += 2 {
		msg = append(msg, gmStr(items[i].(string)), packet.NewMessageElemInt(uint32(items[i+1].(int))))
	}
	msg = append(msg, packet.NewMessageElemInt(0), packet.NewMessageElemInt(1))
	return &packet.GamePacket{At: at, Op: packet.OpcodePartyLootStart, Id: chestOwner, Msg: msg}
}

func lootResult(at time.Time, seq uint32, winner string) *packet.GamePacket {
	return &packet.GamePacket{At: at, Op: packet.OpcodePartyLootResult, Id: chestOwner, Msg: packet.Message{
		packet.NewMessageElemInt(1), packet.NewMessageElemInt(2), packet.NewMessageElemInt(seq), gmStr(winner), gmStr("x"),
	}}
}

func lootOwn(at time.Time) *packet.GamePacket {
	return &packet.GamePacket{At: at, Op: packet.OpcodePartyLootOwn, Id: chestOwner, Msg: packet.Message{
		packet.NewMessageElemInt(0), packet.NewMessageElemInt(0)}}
}

func fiveItems(at time.Time) *packet.GamePacket {
	return lootStart(at, "id:5100037", 1, "id:5300296", 1, "id:5300296", 1, "id:5100439", 1, "id:5100439", 1)
}

func TestPartyChestStates(t *testing.T) {
	p := newEventPublisherForTest(t)
	p.handlePacket(fiveItems(ms(0)))
	for i := uint32(0); i < 5; i++ {
		p.handlePacket(lootResult(ms(10+int(i)), i, "淚無痕"))
	}
	evs := partyEvents(p)
	if len(evs) != 6 { // start + 5 winners; the last carries Done
		t.Fatalf("got %d states, want 6", len(evs))
	}
	first := evs[0]
	if first.EventId != event.EventIdPartyChest || first.Id != fmt.Sprint(chestOwner) || len(first.Members) != 2 || len(first.Items) != 5 || first.Done {
		t.Fatalf("first = %+v", first)
	}
	for _, it := range first.Items {
		if it.Winner != "" {
			t.Fatalf("first state has winner: %+v", first.Items)
		}
	}
	if first.Items[0].ItemClass != 5100037 || first.Items[4].ItemClass != 5100439 {
		t.Fatalf("classes = %+v", first.Items)
	}
	last := evs[len(evs)-1]
	if !last.Done {
		t.Fatalf("last not done")
	}
	for _, it := range last.Items {
		if it.Winner != "淚無痕" {
			t.Fatalf("last = %+v", last.Items)
		}
	}
	// The first state must not be mutated by later results.
	if first.Items[0].Winner != "" {
		t.Fatalf("published state aliased")
	}
}

func TestPartyChestOwnBeforeLastWinner(t *testing.T) {
	p := newEventPublisherForTest(t)
	p.handlePacket(fiveItems(ms(0)))
	for i := uint32(0); i < 4; i++ {
		p.handlePacket(lootResult(ms(10+int(i)), i, "A"))
	}
	p.handlePacket(lootOwn(ms(20)))
	p.handlePacket(lootResult(ms(21), 4, "B"))
	evs := partyEvents(p)
	if len(evs) != 7 {
		t.Fatalf("got %d states, want 7", len(evs))
	}
	own := evs[5]
	if !own.Done || own.Items[4].Winner != "" {
		t.Fatalf("own state = %+v", own)
	}
	last := evs[6]
	if !last.Done || last.Items[4].Winner != "B" {
		t.Fatalf("last = %+v", last)
	}
}

func TestPartyChestStrayResultIgnored(t *testing.T) {
	p := newEventPublisherForTest(t)
	p.handlePacket(lootResult(ms(0), 0, "A"))
	p.handlePacket(lootOwn(ms(1)))
	if n := len(partyEvents(p)); n != 0 {
		t.Fatalf("got %d states, want 0", n)
	}
	p.handlePacket(fiveItems(ms(2)))
	p.handlePacket(lootResult(ms(3), 9, "A")) // out of range
	if n := len(partyEvents(p)); n != 1 {
		t.Fatalf("got %d states, want 1", n)
	}
}

func TestPartyChestEndsOnWarp(t *testing.T) {
	p := newEventPublisherForTest(t)
	p.handlePacket(fiveItems(ms(0)))
	p.handlePacket(&packet.GamePacket{At: ms(5), Op: packet.OpcodeSetLocation, Id: chestOwner, Msg: packet.Message{
		packet.NewMessageElemByte(1), packet.NewMessageElemInt(4016), packet.NewMessageElemInt(1), packet.NewMessageElemInt(1)}})
	p.Lock()
	p.pendingEvents = nil // the warp may flush; only the result matters
	p.Unlock()
	p.handlePacket(lootResult(ms(10), 0, "A"))
	if n := len(partyEvents(p)); n != 0 {
		t.Fatalf("late result published %d states", n)
	}
}

func TestPartyChestItemAttrs(t *testing.T) {
	p := newEventPublisherForTest(t)
	p.handlePacket(lootStart(ms(0), "id:5100310 count:2", 2, "id:5120209 expire:10080", 1))
	evs := partyEvents(p)
	if len(evs) != 1 || len(evs[0].Items) != 2 {
		t.Fatalf("evs = %+v", evs)
	}
	if it := evs[0].Items[0]; it.ItemClass != 5100310 || it.Count != 2 {
		t.Fatalf("item0 = %+v", it)
	}
	if it := evs[0].Items[1]; it.ItemClass != 5120209 || it.Count != 1 {
		t.Fatalf("item1 = %+v", it)
	}
}

func TestChestFixtures(t *testing.T) {
	evs := replayFixture(t, "packet_capture_20261128_154145.pcapng")
	var chests []*event.EventChestOpened
	for _, e := range evs {
		if v, ok := e.(*event.EventChestOpened); ok {
			chests = append(chests, v)
		}
	}
	if len(chests) != 10 {
		t.Fatalf("chests = %d, want 10", len(chests))
	}
	for _, c := range chests {
		wantItems(t, c.Items, event.ChestItem{ItemClass: 5300296, Count: 1}, event.ChestItem{ItemClass: 5100439, Count: 1}, event.ChestItem{ItemClass: 2004, Count: 1})
	}
	// Local open times: 15:58-15:59 x4, 16:18-16:19 x3, 16:35-16:36 x3.
	buckets := map[string]int{}
	for _, c := range chests {
		tm := time.Unix(c.At, 0)
		min := tm.Hour()*60 + tm.Minute()
		switch {
		case min >= 15*60+58 && min <= 15*60+59:
			buckets["15:58"]++
		case min >= 16*60+18 && min <= 16*60+19:
			buckets["16:18"]++
		case min >= 16*60+35 && min <= 16*60+36:
			buckets["16:35"]++
		default:
			buckets["other"]++
		}
	}
	if buckets["15:58"] != 4 || buckets["16:18"] != 3 || buckets["16:35"] != 3 || buckets["other"] != 0 {
		t.Fatalf("chest buckets = %v, want 15:58=4 16:18=3 16:35=3", buckets)
	}

	for _, e := range replayFixture(t, "packet_capture_20261207_173116.pcapng") {
		if v, ok := e.(*event.EventChestOpened); ok {
			t.Fatalf("12/7 has a personal chest event: %+v", v)
		}
	}
}

// partyChestRuns groups party-chest states into runs (a new run starts at a
// fresh all-empty state) and returns the last state of each run.
func partyChestRuns(evs []event.IEvent) []*event.EventPartyChest {
	var runs []*event.EventPartyChest
	for _, e := range evs {
		v, ok := e.(*event.EventPartyChest)
		if !ok {
			continue
		}
		if !v.Done && allEmptyWinners(v) {
			runs = append(runs, v)
		} else if len(runs) > 0 {
			runs[len(runs)-1] = v
		}
	}
	return runs
}

func TestPartyChestFixtures(t *testing.T) {
	// The fixtures below were captured on client v173, which used the party
	// loot opcodes 0xAFEF/0xAFF0/0xAFF4; v174 moved them to 0xAFF5/0xAFF6/0xAFFA.
	t.Skip("party-chest fixtures predate client v174's opcode shift; re-record on v174")

	runs := partyChestRuns(replayFixture(t, "packet_capture_20261128_154145.pcapng"))
	t.Logf("party chest runs: %d", len(runs))
	var winners []string
	for _, s := range runs {
		w := s.Items[0].Winner
		for _, it := range s.Items {
			if it.Winner != w {
				t.Fatalf("mixed winners in %+v", s.Items)
			}
		}
		winners = append(winners, w)
	}
	want := []string{"淚無痕", "蘑菇嫩煎雞", "鮮喫茶"}
	if fmt.Sprint(winners) != fmt.Sprint(want) {
		t.Fatalf("winners = %v, want %v", winners, want)
	}

	var sizes []int
	for _, s := range partyChestRuns(replayFixture(t, "packet_capture_20261207_173116.pcapng")) {
		sizes = append(sizes, len(s.Items))
		for _, it := range s.Items {
			if it.Winner == "" {
				t.Fatalf("empty winner in %+v", s.Items)
			}
		}
	}
	if fmt.Sprint(sizes) != "[14 20]" {
		t.Fatalf("12/7 sizes = %v, want [14 20]", sizes)
	}
}

func allEmptyWinners(s *event.EventPartyChest) bool {
	for _, it := range s.Items {
		if it.Winner != "" {
			return false
		}
	}
	return true
}
