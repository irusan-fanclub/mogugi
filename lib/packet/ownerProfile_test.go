package packet

import (
	"encoding/json"
	"reflect"
	"slices"
	"strings"
	"testing"
)

// Fixtures are iruneko tw166 0x5209 captures, truncated after CMultiClassComponent.

func TestParseOwnerProfile_Giant(t *testing.T) {
	msg, _ := loadFixture(t, "testdata/0x5209_profile_tw166_giant.json")
	p, err := ParseOwnerProfile(msg)
	if err != nil {
		t.Fatalf("ParseOwnerProfile: %v", err)
	}
	if p.Titles == nil || p.Titles.TitleId != 10700 || p.Titles.OptionTitleId != 9180 {
		t.Fatalf("titles = %+v, want 10700/9180", p.Titles)
	}
	if p.Talent == nil || p.Talent.GrandmasterTalentId != 10 || len(p.Talent.OwnedTitleIds) != 96 {
		t.Fatalf("talent = %+v, want gm 10 with 96 owned titles", p.Talent)
	}
	if p.Talent.OwnedTitleIds[0] != 20016 {
		t.Errorf("first owned title = %d, want 20016", p.Talent.OwnedTitleIds[0])
	}
	mc := p.MultiClass
	if mc == nil || mc.CurrentClassId != 10 || len(mc.Classes) != 9 {
		t.Fatalf("multiClass = %+v, want current 10 with 9 classes", mc)
	}
}

// Values read from the fixture: job byte 22 (戰鬥占星術), stats 46, 43 and 42.
func TestParseOwnerProfile_TrainingTalentAndHistory(t *testing.T) {
	msg, _ := loadFixture(t, "testdata/0x5209_profile_tw166_giant.json")
	p, err := ParseOwnerProfile(msg)
	if err != nil {
		t.Fatalf("ParseOwnerProfile: %v", err)
	}
	b, err := json.Marshal(p)
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{`"trainingTalent":22`, `"age":10`, `"rebirths":108`, `"maxLevel":200`} {
		if !strings.Contains(string(b), want) {
			t.Errorf("no %s in the profile", want)
		}
	}
	zero := uint8(0)
	if b, _ = json.Marshal(OwnerProfile{TrainingTalent: &zero}); !strings.Contains(string(b), `"trainingTalent":0`) {
		t.Error("talent 0 is one, it must be sent")
	}
	if b, _ = json.Marshal(OwnerProfile{}); strings.Contains(string(b), "trainingTalent") || strings.Contains(string(b), "age") {
		t.Errorf("unread values must be left out: %s", b)
	}
}

func TestParseOwnerProfile_NoGrandmaster(t *testing.T) {
	msg, _ := loadFixture(t, "testdata/0x5209_profile_tw166_nogm.json")
	p, err := ParseOwnerProfile(msg)
	if err != nil {
		t.Fatalf("ParseOwnerProfile: %v", err)
	}
	if p.Titles == nil || p.Titles.TitleId != 0 || p.Titles.OptionTitleId != 0 {
		t.Errorf("titles = %+v, want zeros", p.Titles)
	}
	if p.Talent == nil || p.Talent.GrandmasterTalentId != 255 || len(p.Talent.OwnedTitleIds) != 12 {
		t.Errorf("talent = %+v, want gm 255 with 12 owned titles", p.Talent)
	}
	if p.MultiClass == nil {
		t.Error("multiClass is nil")
	}
}

func TestParseOwnerProfile_Stardust(t *testing.T) {
	msg, _ := loadFixture(t, "testdata/0x5209_profile_tw166_giant.json")
	p, _ := ParseOwnerProfile(msg)
	want := &OwnerStardust{Grade: 10, Levels: []uint16{5, 5, 5, 5, 5, 1, 1, 1, 1, 1}, Shapes: []uint32{1, 2}}
	if !reflect.DeepEqual(p.Stardust, want) {
		t.Fatalf("stardust = %+v, want %+v", p.Stardust, want)
	}
	// The first five effects are the skills 58100 to 58104.
	for i, level := range want.Levels[:5] {
		if got := p.SkillRanks[uint16(58100+i)]; uint16(got) != level {
			t.Errorf("skill %d has level %d, the effect %d", 58100+i, got, level)
		}
	}

	msg, _ = loadFixture(t, "testdata/0x5209_profile_tw166_nogm.json")
	p, _ = ParseOwnerProfile(msg)
	if want := (&OwnerStardust{Levels: []uint16{}, Shapes: []uint32{}}); !reflect.DeepEqual(p.Stardust, want) {
		t.Errorf("stardust = %+v, want none", p.Stardust)
	}
	if p, _ = ParseOwnerProfile(msg[:200]); p.Stardust != nil {
		t.Errorf("stardust = %+v before the section, want nil", p.Stardust)
	}
}

func TestParseOwnerProfile_TruncatedKeepsEarlierSections(t *testing.T) {
	msg, _ := loadFixture(t, "testdata/0x5209_profile_tw166_giant.json")
	p, err := ParseOwnerProfile(msg[:5000])
	if err == nil {
		t.Fatal("want an error for a truncated message")
	}
	if p.Titles == nil || p.Titles.TitleId != 10700 {
		t.Errorf("titles = %+v, want kept", p.Titles)
	}
	if p.Talent != nil || p.MultiClass != nil || p.EgoWeapons != nil {
		t.Errorf("later sections must be nil, got talent=%v multiClass=%v ego=%v", p.Talent, p.MultiClass, p.EgoWeapons)
	}
}

// An ego-weapon tag the walker does not model must still leave the arcana block
// recoverable by signature.
func TestParseOwnerProfile_UnmodelledEgoTagStillFindsArcana(t *testing.T) {
	msg, _ := loadFixture(t, "testdata/0x5209_profile_tw166_giant.json")
	tag := -1
	for i := len(msg) - 54; i > 0; i-- {
		if v, ok := msg[i].Data().(uint16); ok && v == 0xFFFF {
			tag = i
			break
		}
	}
	if tag < 0 {
		t.Fatal("ego tag not found in fixture")
	}
	broken := append(Message(nil), msg...)
	broken[tag] = NewMessageElemShort(7)

	p, err := ParseOwnerProfile(broken)
	if err == nil {
		t.Error("want the walker error to be reported")
	}
	if p.Titles == nil || p.Talent == nil {
		t.Fatalf("earlier sections lost: %+v", p)
	}
	if p.MultiClass == nil || p.MultiClass.CurrentClassId != 10 || len(p.MultiClass.Classes) != 9 {
		t.Errorf("multiClass = %+v, want current 10 with 9 classes", p.MultiClass)
	}
	// The weapon list was complete before the tag, so it stays.
	whole, _ := ParseOwnerProfile(msg)
	if len(p.EgoWeapons) == 0 || !reflect.DeepEqual(p.EgoWeapons, whole.EgoWeapons) {
		t.Errorf("ego weapons = %+v, want %+v", p.EgoWeapons, whole.EgoWeapons)
	}
}

// egoList returns the index of the weapon count in a fixture and the count.
// After the 17-cell weapons come 11 empty-tail cells and the 0xFFFF tag.
func egoList(t *testing.T, msg Message) (int, int) {
	t.Helper()
	for tag := len(msg) - 54; tag > 0; tag-- {
		if v, ok := msg[tag].Data().(uint16); !ok || v != 0xFFFF {
			continue
		}
		for n := range 100 {
			at := tag - 12 - 17*n
			if v, ok := msg[at].Data().(uint32); ok && v == uint32(n) {
				return at, n
			}
		}
		break
	}
	t.Fatal("ego weapon list not found in fixture")
	return 0, 0
}

func TestParseOwnerProfile_EgoWeapons(t *testing.T) {
	msg, _ := loadFixture(t, "testdata/0x5209_profile_tw166_giant.json")
	at, n := egoList(t, msg)
	if n == 0 {
		t.Fatal("fixture has no ego weapons")
	}
	want := make([]OwnerEgoWeapon, n)
	for k := range want {
		rec := msg[at+1+17*k:]
		want[k] = OwnerEgoWeapon{
			Type:    rec[1].Data().(uint16),
			EId:     rec[4].Data().(uint64),
			Options: rec[13].Data().(string),
		}
	}
	p, err := ParseOwnerProfile(msg)
	if err != nil {
		t.Fatalf("ParseOwnerProfile: %v", err)
	}
	if !reflect.DeepEqual(p.EgoWeapons, want) {
		t.Errorf("ego weapons = %+v, want %+v", p.EgoWeapons, want)
	}
}

func TestParseOwnerProfile_EgoWeaponsJSON(t *testing.T) {
	msg, _ := loadFixture(t, "testdata/0x5209_profile_tw166_giant.json")
	at, _ := egoList(t, msg)
	one := append(Message(nil), msg...)
	one[at+2] = NewMessageElemShort(15)
	one[at+5] = NewMessageElemLong(22518904339460304) // above 2^53
	one[at+14] = NewMessageElemString("101:5,102:5")
	wrongType := append(Message(nil), msg...)
	wrongType[at+1+17+4] = NewMessageElemByte(0) // second weapon's item id

	none, _ := loadFixture(t, "testdata/0x5209_profile_tw166_nogm.json")

	for _, c := range []struct {
		name string
		msg  Message
		json string
	}{
		{"eid as string", one, `"egoWeapons":[{"eid":"22518904339460304","type":15,"options":"101:5,102:5"}`},
		{"no weapons", none, `"egoWeapons":[]`},
		{"cut mid list", msg[:at+1+17+4], `"egoWeapons":null`},
		{"bad record", wrongType, `"egoWeapons":null`},
		{"cut before count", msg[:at], `"egoWeapons":null`},
	} {
		t.Run(c.name, func(t *testing.T) {
			p, _ := ParseOwnerProfile(c.msg)
			out, err := json.Marshal(p)
			if err != nil {
				t.Fatal(err)
			}
			if !strings.Contains(string(out), c.json) {
				i := strings.Index(string(out), `"egoWeapons"`)
				t.Errorf("want %s, got %.200s", c.json, string(out)[max(i, 0):])
			}
		})
	}
}

func TestParseStatSnapshot_LevelsAndType(t *testing.T) {
	msg, _ := loadFixture(t, "testdata/0x5209_profile_tw166_giant.json")
	p := ParseStatSnapshot(msg).Panel(nil)
	if p.Level != 200 || p.CumulatedLevel != 49460 || p.CharType != 8002 {
		t.Errorf("level=%v cumulated=%v type=%v, want 200 / 49460 / 8002", p.Level, p.CumulatedLevel, p.CharType)
	}
}

func TestParseOwnerProfile_NotASnapshot(t *testing.T) {
	p, err := ParseOwnerProfile(Message{NewMessageElemByte(1)})
	if err == nil || p.Titles != nil {
		t.Errorf("want error and no sections, got %+v, %v", p, err)
	}
}

// arcanaBlock returns the index of the arcana record count in the giant
// fixture, whose tail is count, 9 x (Short, Int, Short), 4 x (S,S,S,S,b,h).
func arcanaBlock(msg Message) int { return len(msg) - 24 - 9*3 - 1 }

// asV175 rewrites a tw166 snapshot into the client v175 arcana layout, where
// every record ends with an extra Int (awakening exp).
func asV175(t *testing.T, msg Message, exp map[uint16]uint32) Message {
	t.Helper()
	at := arcanaBlock(msg)
	if n, ok := msg[at].Data().(uint32); !ok || n != 9 {
		t.Fatalf("arcana count not at %d", at)
	}
	out := append(Message(nil), msg[:at+1]...)
	for k := range 9 {
		rec := msg[at+1+3*k : at+4+3*k]
		out = append(out, rec...)
		out = append(out, NewMessageElemInt(exp[rec[0].Data().(uint16)]))
	}
	return append(out, msg[at+1+27:]...)
}

func TestParseOwnerProfile_V175AwakeningExp(t *testing.T) {
	old, _ := loadFixture(t, "testdata/0x5209_profile_tw166_giant.json")
	p, err := ParseOwnerProfile(asV175(t, old, map[uint16]uint32{10: 140650}))
	if err != nil {
		t.Fatalf("ParseOwnerProfile: %v", err)
	}
	mc := p.MultiClass
	if mc == nil || mc.CurrentClassId != 10 || len(mc.Classes) != 9 {
		t.Fatalf("multiClass = %+v, want current 10 with 9 classes", mc)
	}
	// Present in the packet, so a 0 is a real 0.
	for _, c := range mc.Classes {
		want := uint32(0)
		if c.ClassId == 10 {
			want = 140650
		}
		if c.AwakeningExp == nil || *c.AwakeningExp != want {
			t.Errorf("class %d awakening exp = %v, want %d", c.ClassId, c.AwakeningExp, want)
		}
	}
}

func TestParseOwnerProfile_NoAwakeningExpBeforeV175(t *testing.T) {
	msg, _ := loadFixture(t, "testdata/0x5209_profile_tw166_giant.json")
	p, err := ParseOwnerProfile(msg)
	if err != nil {
		t.Fatalf("ParseOwnerProfile: %v", err)
	}
	raw, err := json.Marshal(p)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(raw), "awakeningExp") {
		t.Errorf("unread awakening exp is sent: %s", raw)
	}
}

// Ego-weapon tags seen on live snapshots, each with the values it carries.
func TestParseOwnerProfile_EgoTags(t *testing.T) {
	t.Run("0x00", func(t *testing.T) { testEgoTag(t, 0x00, NewMessageElemInt(50), NewMessageElemInt(10)) })
	t.Run("0x0D", func(t *testing.T) { testEgoTag(t, 0x0D) })
	t.Run("0x08", func(t *testing.T) { testEgoTag(t, 0x08, NewMessageElemFloat(1.5)) })
	t.Run("0x0B", func(t *testing.T) { testEgoTag(t, 0x0B, NewMessageElemByte(1)) })
}

func testEgoTag(t *testing.T, value uint16, payload ...IMessageElem) {
	t.Helper()
	old, _ := loadFixture(t, "testdata/0x5209_profile_tw166_giant.json")
	tag := -1
	for i := arcanaBlock(old); i > 0; i-- {
		if v, ok := old[i].Data().(uint16); ok && v == 0xFFFF {
			tag = i
			break
		}
	}
	if tag < 0 {
		t.Fatal("ego tag not found in fixture")
	}
	msg := append(Message(nil), old[:tag]...)
	msg = append(msg, NewMessageElemShort(value))
	msg = append(msg, payload...)
	msg = append(msg, old[tag+1:]...)
	p, err := ParseOwnerProfile(asV175(t, msg, nil))
	if err != nil {
		t.Fatalf("ParseOwnerProfile: %v", err)
	}
	if p.MultiClass == nil || p.MultiClass.CurrentClassId != 10 {
		t.Errorf("multiClass = %+v, want current 10", p.MultiClass)
	}
}

// A record that starts with 0 carries nothing else, so the list is unread.
func TestParseOwnerProfile_EmptyEgoRecords(t *testing.T) {
	msg, _ := loadFixture(t, "testdata/0x5209_profile_tw166_giant.json")
	at, n := egoList(t, msg)
	msg = slices.Concat(msg[:at+1], zeroInts(n), msg[at+1+17*n:])
	p, err := ParseOwnerProfile(msg)
	if err != nil {
		t.Fatalf("ParseOwnerProfile: %v", err)
	}
	if p.EgoWeapons != nil {
		t.Errorf("ego weapons = %+v, want nil", p.EgoWeapons)
	}
}

// The count between CShapeShiftComponent and the next list has 7-cell records.
func TestParseOwnerProfile_Feature395Records(t *testing.T) {
	msg, _ := loadFixture(t, "testdata/0x5209_profile_tw166_giant.json")
	whole, err := ParseOwnerProfile(msg)
	if err != nil {
		t.Fatalf("ParseOwnerProfile: %v", err)
	}
	// Two empty lists, then "iqqSbi", then the 20 entries of CRegisterComponent.
	ego, _ := egoList(t, msg)
	at := ego - 5 - 1 - 2*20 - 6 - 2
	if v, ok := msg[at].Data().(uint32); !ok || v != 0 {
		t.Fatalf("element %d = %v, want an empty list", at, msg[at])
	}
	record := Message{NewMessageElemInt(175), NewMessageElemByte(1), NewMessageElemInt(3100), NewMessageElemInt(1),
		NewMessageElemInt(2), NewMessageElemInt(15000), NewMessageElemInt(410005)}
	msg = slices.Concat(msg[:at], Message{NewMessageElemInt(2)}, record, record, msg[at+1:])
	p, err := ParseOwnerProfile(msg)
	if err != nil {
		t.Fatalf("ParseOwnerProfile: %v", err)
	}
	if !reflect.DeepEqual(p, whole) {
		t.Error("the records changed the rest of the profile")
	}
}

// skillList returns the index of the first skill record in a fixture and the
// record count sent in front of it.
func skillList(t *testing.T, msg Message) (int, int) {
	t.Helper()
	for i, e := range msg {
		if b, ok := e.Data().([]byte); ok && len(b) == 76 {
			n, ok := msg[i-1].Data().(uint16)
			if !ok {
				t.Fatalf("no skill count in front of element %d", i)
			}
			return i, int(n)
		}
	}
	t.Fatal("skill list not found in fixture")
	return 0, 0
}

func TestParseOwnerProfile_SkillRanks(t *testing.T) {
	msg, _ := loadFixture(t, "testdata/0x5209_profile_tw166_giant.json")
	at, n := skillList(t, msg)
	p, err := ParseOwnerProfile(msg)
	if err != nil {
		t.Fatalf("ParseOwnerProfile: %v", err)
	}
	if len(p.SkillRanks) != n {
		t.Fatalf("got %d skill ranks, want %d", len(p.SkillRanks), n)
	}
	for _, e := range msg[at : at+n] {
		b := e.Data().([]byte)
		id := uint16(b[0]) | uint16(b[1])<<8
		if got, ok := p.SkillRanks[id]; !ok || got != b[4] {
			t.Errorf("skill %d rank = %d (present %v), want %d", id, got, ok, b[4])
		}
	}
}

func TestParseOwnerProfile_ShortSkillRecord(t *testing.T) {
	msg, _ := loadFixture(t, "testdata/0x5209_profile_tw166_giant.json")
	at, _ := skillList(t, msg)
	broken := append(Message(nil), msg...)
	broken[at+1] = NewMessageElemBin([]byte{1, 0, 0, 0})

	p, err := ParseOwnerProfile(broken)
	if err != nil {
		t.Fatalf("ParseOwnerProfile: %v", err)
	}
	if p.SkillRanks != nil {
		t.Errorf("skill ranks = %d entries, want nil", len(p.SkillRanks))
	}
	if p.Titles == nil || p.Talent == nil || p.MultiClass == nil {
		t.Errorf("other sections lost: %+v", p)
	}
}

type runeRec struct {
	kind, level   uint16
	options       [3]uint32
	slot, classId uint16
}

// oghamTail builds what follows the arcana block up to the ogham rune list,
// with every variable-length part populated so a wrong shape desyncs.
func oghamTail(runes ...runeRec) Message {
	b, h := NewMessageElemByte, NewMessageElemShort
	i, q := NewMessageElemInt, NewMessageElemLong
	m := Message{
		b(1), q(1), h(2), i(3), i(4), i(5), i(6), i(7),
		h(2), h(2), h(1), h(2), h(8), h(9), h(3), h(0), h(1), h(4), h(1), h(5),
		b(0), b(0),
		h(2), h(1), b(2), b(3), h(4), b(5), b(6),
		i(1), q(2), i(3), i(4),
		h(uint16(len(runes))),
	}
	for k, r := range runes {
		m = append(m, h(uint16(k+1)), h(r.kind), h(r.level),
			i(r.options[0]), i(r.options[1]), i(r.options[2]),
			h(0), b(0), h(r.slot), h(r.classId))
	}
	return append(m, i(0))
}

// withOgham is the giant fixture (current class 10) in the v175 layout with
// tail appended.
func withOgham(t *testing.T, tail Message) Message {
	t.Helper()
	old, _ := loadFixture(t, "testdata/0x5209_profile_tw166_giant.json")
	return append(asV175(t, old, nil), tail...)
}

var oghamSample = []runeRec{
	{kind: 12, level: 3, options: [3]uint32{10, 1659, 0}, slot: 2, classId: 10},
	{kind: 13, level: 1, options: [3]uint32{11, 0, 0}, slot: 0, classId: 10},
	{kind: 14, level: 2, options: [3]uint32{12, 0, 0}, slot: 1, classId: 11},
}

var oghamWant = []OwnerRune{{Kind: 12, Level: 3, Options: []uint32{10, 1659}, Slot: 2}}

func TestParseOwnerProfile_Ogham(t *testing.T) {
	p, err := ParseOwnerProfile(withOgham(t, oghamTail(oghamSample...)))
	if err != nil {
		t.Fatalf("ParseOwnerProfile: %v", err)
	}
	if !reflect.DeepEqual(p.Ogham, oghamWant) {
		t.Errorf("ogham = %+v, want %+v", p.Ogham, oghamWant)
	}
}

// The walker must report "nothing equipped" as [] and "not read" as null.
func TestParseOwnerProfile_OghamEmptyAndUnread(t *testing.T) {
	full := oghamTail(oghamSample...)
	oldFormat := oghamTail()
	at := len(oldFormat) - 2 // the rune count
	oldFormat[at] = NewMessageElemByte(0)

	for _, c := range []struct {
		name string
		tail Message
		json string
	}{
		{"no runes", oghamTail(), `"ogham":[]`},
		{"none equipped", oghamTail(oghamSample[1]), `"ogham":[]`},
		{"old format", oldFormat, `"ogham":null`},
		{"cut mid record", full[:len(full)-5], `"ogham":null`},
		{"absent", nil, `"ogham":null`},
	} {
		t.Run(c.name, func(t *testing.T) {
			p, err := ParseOwnerProfile(withOgham(t, c.tail))
			if err != nil {
				t.Fatalf("ParseOwnerProfile: %v", err)
			}
			if p.Titles == nil || p.Talent == nil || p.MultiClass == nil || p.SkillRanks == nil {
				t.Fatalf("earlier sections lost: %+v", p)
			}
			out, err := json.Marshal(p)
			if err != nil {
				t.Fatal(err)
			}
			if !strings.Contains(string(out), c.json) {
				t.Errorf("want %s in %s", c.json, out)
			}
		})
	}
}

func TestParseOwnerProfile_OghamAfterScannedArcana(t *testing.T) {
	msg := withOgham(t, oghamTail(oghamSample...))
	tag := -1
	for i := len(msg) - len(oghamTail(oghamSample...)) - 54; i > 0; i-- {
		if v, ok := msg[i].Data().(uint16); ok && v == 0xFFFF {
			tag = i
			break
		}
	}
	if tag < 0 {
		t.Fatal("ego tag not found in fixture")
	}
	msg[tag] = NewMessageElemShort(7)

	p, err := ParseOwnerProfile(msg)
	if err == nil {
		t.Error("want the walker error to be reported")
	}
	if !reflect.DeepEqual(p.Ogham, oghamWant) {
		t.Errorf("ogham = %+v, want %+v", p.Ogham, oghamWant)
	}
}
