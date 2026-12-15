package app

import (
	"context"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/irusan-fanclub/mogugi/lib/event"
	"github.com/irusan-fanclub/mogugi/lib/packet"
)

// typedMsg builds a message from "type:value" tokens as the capture dumps
// print them (1 byte, 2 short, 3 int, 4 long, 6 string; "6:" is empty).
func typedMsg(t *testing.T, spec string) packet.Message {
	t.Helper()
	var m packet.Message
	for _, tok := range strings.Fields(spec) {
		k, v, _ := strings.Cut(tok, ":")
		if k == "6" {
			m = append(m, packet.NewMessageElemString(strings.ReplaceAll(v, "_", " ")))
			continue
		}
		n, err := strconv.ParseUint(v, 10, 64)
		if err != nil {
			t.Fatalf("bad token %q", tok)
		}
		switch k {
		case "1":
			m = append(m, packet.NewMessageElemByte(uint8(n)))
		case "2":
			m = append(m, packet.NewMessageElemShort(uint16(n)))
		case "3":
			m = append(m, packet.NewMessageElemInt(uint32(n)))
		case "4":
			m = append(m, packet.NewMessageElemLong(n))
		default:
			t.Fatalf("bad type %q", tok)
		}
	}
	return m
}

// 0x8E98 of 12/11 22:16:23 (character switch while in a party), 5 members.
const partyJoinedSpec = `1:1 4:18014458639024384 6:GOGOGOGO 4:4503599631461471 1:1 3:0 3:0 4:0 3:8 3:0 3:14 6: 6: 3:5 ` +
	`3:4 4:4503599628180874 6:嵐嵐小雞 1:1 3:35059 3:24331 3:37041 1:1 3:0 3:100 3:1 1:0 2:128 3:0 3:0 3:0 3:0 3:0 3:3 3:0 3:0 4:0 ` +
	`3:1 4:4503599629756232 6:鮮喫茶 1:1 3:3100 3:292506 3:347423 1:0 3:99 3:100 3:1 1:0 2:128 3:0 3:0 3:0 3:0 3:0 3:13 3:0 3:0 4:0 ` +
	`3:6 4:4503599630064521 6:悠哉瑪琦 1:1 3:35036 3:38041 3:16079 1:0 3:0 3:100 3:1 1:0 2:128 3:0 3:0 3:0 3:0 3:0 3:1 3:0 3:0 4:0 ` +
	`3:5 4:4503599631461471 6:鬼璃喵 1:1 3:3100 3:292199 3:347786 1:0 3:100 3:100 3:3 1:0 2:128 3:0 3:0 3:0 3:0 3:0 3:1001 3:0 3:0 4:0 ` +
	`3:2 4:4503599632926878 6:地獄哞菇 1:1 3:3100 3:292242 3:347745 1:0 3:100 3:100 3:1 1:0 2:128 3:0 3:0 3:0 3:0 3:0 3:1 3:0 3:0 4:0 1:0`

// 0x8E95 of 12/15 14:02:32: one member with a pet, then the wanted-board tail.
const partyCreatedPetSpec = `1:1 4:18014458639025227 6:地域磨菇的隊伍 4:4503599630022047 1:0 3:0 3:0 4:0 3:8 3:0 3:0 6: 6: 3:1 ` +
	`3:1 4:4503599630022047 6:地域磨菇 1:1 3:4016 3:97189 3:125193 1:0 3:100 3:100 3:3 1:0 2:128 3:0 3:0 3:0 3:0 3:0 3:3 3:0 3:0 ` +
	`4:4504699144053550 6:惡犬巾巾01 1:1 3:4016 3:97150 3:125162 1:0 3:100 3:100 3:1 1:0 2:128 3:0 3:0 3:0 3:0 3:0 3:0 3:0 3:0 ` +
	`1:1 1:1 4:18014458639025227 4:4503599630022047 6:地域磨菇 1:0 1:0 1:0 6:地域磨菇的隊伍 6: 6: 6: 2:0 3:0 3:1 3:8 1:0 6:CHANNEL8 3:8 6:是隊長的隊伍. 1:0`

// A member carrying two party-UI buffs (12/11 21:34:32, Chusue).
const memberWithBuffsSpec = `3:8 4:4503599630204509 6:Chusue 1:1 3:35057 3:36252 3:14257 1:0 3:100 3:100 3:3 1:0 2:128 3:0 3:0 3:0 3:0 ` +
	`3:2 3:193 6:SPDPC:f:1.79968; 3:680 6:MCMBAMIN:f:96.897217; 3:47 3:0 3:0 4:0`

func memberNames(ms []event.PartyMember) string {
	var out []string
	for _, m := range ms {
		out = append(out, m.Name)
	}
	return strings.Join(out, ",")
}

func TestParsePartyListReadsEveryMember(t *testing.T) {
	ms, ok := parsePartyList(typedMsg(t, partyJoinedSpec))
	if !ok {
		t.Fatal("parse failed")
	}
	if got := memberNames(ms); got != "嵐嵐小雞,鮮喫茶,悠哉瑪琦,鬼璃喵,地獄哞菇" {
		t.Fatalf("members = %s", got)
	}
	if ms[4].Id != "4503599632926878" {
		t.Fatalf("id = %s", ms[4].Id)
	}
}

func TestParsePartyListSkipsPets(t *testing.T) {
	ms, ok := parsePartyList(typedMsg(t, partyCreatedPetSpec))
	if !ok || memberNames(ms) != "地域磨菇" {
		t.Fatalf("members = %v ok=%v", ms, ok)
	}
}

func TestParsePartyMemberSkipsBuffPairs(t *testing.T) {
	m, next, ok := parsePartyMember(typedMsg(t, memberWithBuffsSpec), 0)
	if !ok || m.Name != "Chusue" || next != 26 {
		t.Fatalf("member = %+v next=%d ok=%v", m, next, ok)
	}
}

func TestParsePartyListRejectsTruncated(t *testing.T) {
	msg := typedMsg(t, partyJoinedSpec)
	if _, ok := parsePartyList(msg[:40]); ok {
		t.Fatal("truncated list parsed")
	}
}

func partyPacket(t *testing.T, op packet.OpCode, receiver uint64, at int64, spec string) *packet.GamePacket {
	return &packet.GamePacket{Op: op, Id: receiver, At: time.Unix(at, 0), Msg: typedMsg(t, spec)}
}

// takeParties returns the published roster events and clears the queue.
func takeParties(p *eventPublisher) []*event.EventParty {
	p.Lock()
	defer p.Unlock()
	var out []*event.EventParty
	for _, e := range p.pendingEvents {
		if v, ok := e.(*event.EventParty); ok {
			out = append(out, v)
		}
	}
	p.pendingEvents = p.pendingEvents[:0]
	return out
}

func TestHandlePartyTracksJoinsAndLeaves(t *testing.T) {
	p := newEventPublisherForTest(t)
	const me = 4503599632926878
	p.ownerId = me
	p.handleParty(partyPacket(t, packet.OpcodePartyJoined, me, 100, partyJoinedSpec))
	got := takeParties(p)
	if len(got) != 1 || got[0].At != 100 || got[0].Id != "4503599632926878" || len(got[0].Members) != 5 {
		t.Fatalf("joined = %+v", got)
	}

	p.handleParty(partyPacket(t, packet.OpcodePartyMemberJoined, me, 110, memberWithBuffsSpec))
	p.handleParty(partyPacket(t, packet.OpcodePartyMemberLeft, me, 120, "4:4503599629756232"))
	got = takeParties(p)
	if len(got) != 2 || memberNames(got[1].Members) != "嵐嵐小雞,悠哉瑪琦,鬼璃喵,地獄哞菇,Chusue" {
		t.Fatalf("after join/leave = %+v", got)
	}

	// A repeat of the same leave changes nothing.
	p.handleParty(partyPacket(t, packet.OpcodePartyMemberLeft, me, 121, "4:4503599629756232"))
	if got = takeParties(p); len(got) != 0 {
		t.Fatalf("repeat leave published %+v", got)
	}

	p.handleParty(partyPacket(t, packet.OpcodePartyLeft, me, 130, "1:1"))
	got = takeParties(p)
	if len(got) != 1 || len(got[0].Members) != 0 || got[0].At != 130 {
		t.Fatalf("left = %+v", got)
	}
}

func TestHandlePartyOtherReceiverIsKeptButNotPublished(t *testing.T) {
	p := newEventPublisherForTest(t)
	p.ownerId = 1
	p.handleParty(partyPacket(t, packet.OpcodePartyJoined, 4503599632926878, 100, partyJoinedSpec))
	if got := takeParties(p); len(got) != 0 {
		t.Fatalf("published for another client: %+v", got)
	}
	// Switching to that character publishes its roster.
	p.setOwnerCharacter(4503599632926878, "地獄哞菇")
	got := takeParties(p)
	if len(got) != 1 || len(got[0].Members) != 5 {
		t.Fatalf("on owner switch = %+v", got)
	}
}

func TestHandlePartyMemberUpdateSeedsOnlyUnknownRoster(t *testing.T) {
	p := newEventPublisherForTest(t)
	const me = 4503599630022047
	p.ownerId = me
	update := "4:18014458639025227 3:2 4:4503599632926878 6:地獄哞菇 1:1 3:35012"
	p.handleParty(partyPacket(t, packet.OpcodePartyMemberUpdate, me, 100, update))
	got := takeParties(p)
	if len(got) != 1 || memberNames(got[0].Members) != "地獄哞菇" {
		t.Fatalf("seeded = %+v", got)
	}

	// After leaving, a late update must not bring the member back.
	p.handleParty(partyPacket(t, packet.OpcodePartyLeft, me, 110, "1:1"))
	p.handleParty(partyPacket(t, packet.OpcodePartyMemberUpdate, me, 111, update))
	got = takeParties(p)
	if len(got) != 1 || len(got[0].Members) != 0 {
		t.Fatalf("after leave = %+v", got)
	}
}

func TestLeadEventsCarryTheRoster(t *testing.T) {
	p := newEventPublisherForTest(t)
	const me = 4503599632926878
	p.ownerId = me
	p.ownerName = "地獄哞菇"
	p.handleParty(partyPacket(t, packet.OpcodePartyJoined, me, 100, partyJoinedSpec))
	p.Lock()
	lead := p.leadEventsLocked(true)
	p.Unlock()
	for _, e := range lead {
		if v, ok := e.(*event.EventParty); ok {
			if v.At != 100 || len(v.Members) != 5 {
				t.Fatalf("lead roster = %+v", v)
			}
			return
		}
	}
	t.Fatal("no roster in lead events")
}

// Run summaries list the roster: a teammate without damage is in, a
// stranger who hit the boss is out.
func TestSummaryPlayersFollowTheRoster(t *testing.T) {
	lines := []string{
		`{"EventId":14,"At":900,"Id":"100","Name":"me"}`,
		`{"EventId":46,"At":900,"Id":"100","Members":[{"Id":"100","Name":"me"},{"Id":"200","Name":"idle"}]}`,
		`{"EventId":1,"At":1000,"Id":"900","Name":"b","RaceId":7601,"OwnerId":""}`,
		`{"EventId":1,"At":1000,"Id":"100","Name":"me","RaceId":10001,"OwnerId":""}`,
		`{"EventId":1,"At":1000,"Id":"300","Name":"stranger","RaceId":10001,"OwnerId":""}`,
		`{"EventId":3,"At":1000,"Id":"100","TargetId":"900","SkillId":59166,"Damage":100}`,
		`{"EventId":3,"At":1010,"Id":"300","TargetId":"900","SkillId":59166,"Damage":500}`,
		`{"EventId":3,"At":1100,"Id":"100","TargetId":"900","SkillId":59166,"Damage":100}`,
	}
	acc := newRunAccum("brileith", "MRD_1S")
	for _, l := range lines {
		if e := decodeDungeonEvent([]byte(l)); e != nil {
			acc.observe(e)
		}
	}
	sum := acc.buildSummary()
	if sum == nil {
		t.Fatal("no summary")
	}
	f := sum.Fights[0]
	var names []string
	for _, pl := range f.Players {
		names = append(names, pl.Name)
	}
	if strings.Join(names, ",") != "me,idle" || f.PartySize != 2 || f.Players[1].Damage != 0 {
		t.Fatalf("players = %v size=%d", f.Players, f.PartySize)
	}
}

// Solo (an empty roster) lists only the local character.
func TestSummaryEmptyRosterIsSolo(t *testing.T) {
	lines := []string{
		`{"EventId":14,"At":900,"Id":"100","Name":"me"}`,
		`{"EventId":46,"At":0,"Id":"100"}`,
		`{"EventId":1,"At":1000,"Id":"900","Name":"b","RaceId":7601,"OwnerId":""}`,
		`{"EventId":1,"At":1000,"Id":"100","Name":"me","RaceId":10001,"OwnerId":""}`,
		`{"EventId":1,"At":1000,"Id":"300","Name":"stranger","RaceId":10001,"OwnerId":""}`,
		`{"EventId":3,"At":1000,"Id":"300","TargetId":"900","SkillId":59166,"Damage":500}`,
		`{"EventId":3,"At":1100,"Id":"100","TargetId":"900","SkillId":59166,"Damage":100}`,
	}
	acc := newRunAccum("brileith", "MRD_1S")
	for _, l := range lines {
		if e := decodeDungeonEvent([]byte(l)); e != nil {
			acc.observe(e)
		}
	}
	f := acc.buildSummary().Fights[0]
	if len(f.Players) != 1 || f.Players[0].Name != "me" {
		t.Fatalf("players = %+v", f.Players)
	}
}

// A replay starts with no party; returning to live brings the live one back.
func TestReplayKeepsTheLiveRoster(t *testing.T) {
	p := &eventPublisher{
		ctx:         context.Background(),
		entityCache: make(entityCache),
		clientMap:   make(map[uint32]*eventClient),
		packetCh:    make(chan *packet.GamePacket, 1),
		ownerId:     4503599632926878,
	}
	p.handleParty(partyPacket(t, packet.OpcodePartyJoined, p.ownerId, 100, partyJoinedSpec))
	p.switchReader(nil, "replay", true)
	p.Lock()
	n := len(p.parties)
	p.Unlock()
	if n != 0 {
		t.Fatalf("replay kept %d rosters", n)
	}
	p.switchReader(nil, "live", true)
	p.Lock()
	e := p.partyEventLocked(p.ownerId)
	p.Unlock()
	if len(e.Members) != 5 {
		t.Fatalf("live roster = %+v", e)
	}
}
