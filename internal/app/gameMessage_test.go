package app

import (
	"testing"
	"time"

	"github.com/irusan-fanclub/mogugi/lib/event"
	"github.com/irusan-fanclub/mogugi/lib/packet"
)

const (
	gmPlayerId = uint64(0x0010000000000001)
	gmNpcId    = uint64(4767482418465211)
)

func gmStr(s string) packet.IMessageElem { return packet.NewMessageElemString(s) }

// chat526C builds a 0x526C packet: (Byte kind, name/tag, text) plus an
// optional 7-element tail whose [6] is subType.
func chat526C(id uint64, kind uint8, name, text string, subType *uint32) *packet.GamePacket {
	msg := packet.Message{packet.NewMessageElemByte(kind), gmStr(name), gmStr(text)}
	if subType != nil {
		msg = append(msg,
			packet.NewMessageElemInt(0), packet.NewMessageElemInt(0), packet.NewMessageElemInt(0),
			packet.NewMessageElemInt(*subType))
	}
	return &packet.GamePacket{At: time.UnixMilli(1_793_193_606_123), Op: packet.OpcodeChat, Id: id, Msg: msg}
}

func u32(v uint32) *uint32 { return &v }

func gameMessages(p *eventPublisher) []*event.EventGameMessage {
	p.Lock()
	defer p.Unlock()
	var out []*event.EventGameMessage
	for _, e := range p.pendingEvents {
		if m, ok := e.(*event.EventGameMessage); ok {
			out = append(out, m)
		}
	}
	return out
}

func oneGameMessage(t *testing.T, p *eventPublisher) *event.EventGameMessage {
	t.Helper()
	got := gameMessages(p)
	if len(got) != 1 {
		t.Fatalf("got %d game messages, want 1", len(got))
	}
	return got[0]
}

func TestGameMessage526CName(t *testing.T) {
	p := newEventPublisherForTest(t)
	p.handlePacket(chat526C(gmPlayerId, 0, "鮮喫茶", "條個設定", nil))
	m := oneGameMessage(t, p)
	if m.Type != "*/-" || m.From != "鮮喫茶" || m.SenderKind != "player" || m.Opcode != "526C" ||
		m.Message != "條個設定" || m.Id != "4503599627370497" || m.AtMs != 1_793_193_606_123 || m.At != 1_793_193_606 {
		t.Fatalf("got %+v", m)
	}
}

func TestGameMessage526CEmoteDropped(t *testing.T) {
	p := newEventPublisherForTest(t)
	p.handlePacket(chat526C(gmPlayerId, 1, "月之軌跡", "(火大)", nil))
	if got := gameMessages(p); len(got) != 0 {
		t.Fatalf("emote produced %+v", got)
	}
}

func TestGameMessageBroadcastSplitsFirstColon(t *testing.T) {
	p := newEventPublisherForTest(t)
	text := "XXX+凱琳 : 賣 A : B [1/8名]"
	p.handlePacket(chat526C(gmPlayerId, 0, "<ALL_CHANNELS>", text, u32(11)))
	m := oneGameMessage(t, p)
	if m.From != "XXX+凱琳" || m.Type != "<ALL_CHANNELS>/11" || m.Message != text {
		t.Fatalf("got %+v", m)
	}
}

func TestGameMessagePersonalShopNotSplit(t *testing.T) {
	p := newEventPublisherForTest(t)
	p.handlePacket(chat526C(gmPlayerId, 0, "<PERSONALSHOP>", "某人 : 賣東西", u32(7)))
	m := oneGameMessage(t, p)
	if m.From != "" || m.Type != "<PERSONALSHOP>/7" {
		t.Fatalf("got %+v", m)
	}
}

func noticeOf(id uint64, category uint8, text string) *packet.GamePacket {
	return &packet.GamePacket{At: time.Now(), Op: packet.OpcodeNotice, Id: id,
		Msg: packet.Message{packet.NewMessageElemByte(category), gmStr(text)}}
}

func TestGameMessageNotice13Splits(t *testing.T) {
	p := newEventPublisherForTest(t)
	p.handlePacket(noticeOf(gmPlayerId, 13, "路人 : 大家好 : 嗨"))
	m := oneGameMessage(t, p)
	if m.From != "路人" || m.Type != "13" || m.Opcode != "526D" {
		t.Fatalf("got %+v", m)
	}
}

func TestGameMessageNoticeSelfVsServer(t *testing.T) {
	p := newEventPublisherForTest(t) // ownerId = 999
	p.handlePacket(noticeOf(999, 1, "a"))
	p.handlePacket(noticeOf(0x3000000000000000, 1, "b"))
	got := gameMessages(p)
	if len(got) != 2 || got[0].SenderKind != "self" || got[1].SenderKind != "server" {
		t.Fatalf("got %+v", got)
	}
}

func TestGameMessageSystemMsg(t *testing.T) {
	p := newEventPublisherForTest(t)
	p.handlePacket(&packet.GamePacket{At: time.Now(), Op: packet.OpcodeSystemMsg, Id: 0x3000000000000000,
		Msg: packet.Message{gmStr("<SYSTEM>"), gmStr("系統訊息"), packet.NewMessageElemInt(0)}})
	m := oneGameMessage(t, p)
	if m.Type != "<SYSTEM>" || m.Opcode != "5287" || m.SenderKind != "server" || m.From != "" {
		t.Fatalf("got %+v", m)
	}
}

func partyChatOf(eid uint64, text string) *packet.GamePacket {
	return &packet.GamePacket{At: time.Now(), Op: packet.OpcodePartyChat, Id: 999,
		Msg: packet.Message{packet.NewMessageElemLong(eid), gmStr(text), packet.NewMessageElemInt(0)}}
}

func TestGameMessagePartyChat(t *testing.T) {
	p := newEventPublisherForTest(t)
	p.entityCache[gmPlayerId] = &entityInfoExtend{EntityInfo: &packet.EntityInfo{Id: gmPlayerId, Name: "隊員A"}}
	p.handlePacket(partyChatOf(gmPlayerId, "hi"))
	p.handlePacket(partyChatOf(0x0010000000000099, "who"))
	got := gameMessages(p)
	if len(got) != 2 {
		t.Fatalf("got %d", len(got))
	}
	if got[0].Id != "4503599627370497" || got[0].From != "隊員A" || got[0].SenderKind != "player" || got[0].Type != "-" {
		t.Fatalf("known: %+v", got[0])
	}
	if got[1].From != "" {
		t.Fatalf("unknown: %+v", got[1])
	}
}

func TestGameMessagePartyChatSelf(t *testing.T) {
	p := newEventPublisherForTest(t)
	p.ownerName = "我"
	p.handlePacket(partyChatOf(999, "隊伍123"))
	m := oneGameMessage(t, p)
	if m.From != "我" || m.SenderKind != "self" {
		t.Fatalf("got %+v", m)
	}
}

func TestGameMessageWhisperSelf(t *testing.T) {
	p := newEventPublisherForTest(t)
	p.ownerName = "我"
	whisper := func(name string) *packet.GamePacket {
		return &packet.GamePacket{At: time.Now(), Op: packet.OpcodeWhisper, Id: 999,
			Msg: packet.Message{gmStr(name), gmStr(name), gmStr("text")}}
	}
	p.handlePacket(whisper("我"))
	p.handlePacket(whisper("別人"))
	got := gameMessages(p)
	if len(got) != 2 || got[0].SenderKind != "self" || got[1].SenderKind != "player" ||
		got[1].From != "別人" || got[0].Opcode != "5276" || got[0].Type != "-" {
		t.Fatalf("got %+v", got)
	}
}

func TestGameMessageNpcKind(t *testing.T) {
	p := newEventPublisherForTest(t)
	p.handlePacket(chat526C(gmNpcId, 0, "某NPC", "喵", nil))
	if m := oneGameMessage(t, p); m.SenderKind != "npc" {
		t.Fatalf("got %+v", m)
	}
}

func TestGameMessageFixtures(t *testing.T) {
	names := []string{
		"packet_capture_20261128_154145.pcapng",
		"packet_capture_20261207_173116.pcapng",
		"packet_capture_20261208_074047.pcapng",
	}
	perFile := map[string][]*event.EventGameMessage{}
	count := map[string]int{}
	for _, n := range names {
		for _, e := range replayFixture(t, n) {
			if m, ok := e.(*event.EventGameMessage); ok {
				perFile[n] = append(perFile[n], m)
				count[m.Opcode]++
				if m.Opcode == "526C" && m.Message == "(火大)" {
					t.Errorf("%s: emote leaked: %+v", n, m)
				}
			}
		}
	}
	t.Logf("per opcode: %v", count)
	for _, op := range []string{"526C", "526D", "5287", "8EA8", "5276"} {
		if count[op] == 0 {
			t.Errorf("no %s event in any capture", op)
		}
	}

	found := false
	for _, m := range perFile[names[0]] {
		if m.Type == "<ALL_CHANNELS>/11" && m.From == "五花八門七拐" {
			found = true
		}
	}
	if !found {
		t.Error("11/28: no <ALL_CHANNELS>/11 from 五花八門七拐")
	}

	// The 隊伍123 line is in the 12/7 file (sent 07:33 on 12/8, after midnight).
	party := false
	for _, m := range perFile[names[1]] {
		if m.Opcode == "8EA8" && m.Message == "隊伍123" && m.SenderKind == "self" && m.From == "蘑菇嫩煎雞" {
			party = true
		}
	}
	if !party {
		t.Error("12/7 file: no self 8EA8 隊伍123")
	}

	whispers, selfWhispers := 0, 0
	for _, m := range perFile[names[2]] {
		if m.Opcode == "5276" {
			whispers++
			if m.SenderKind == "self" {
				selfWhispers++
			}
		}
	}
	if whispers != 4 || selfWhispers != 2 {
		t.Errorf("12/8 file: %d whispers (%d self), want 4 with 2 self", whispers, selfWhispers)
	}
}
