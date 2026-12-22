package packet

import "testing"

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

func TestParseOwnerProfile_TruncatedKeepsEarlierSections(t *testing.T) {
	msg, _ := loadFixture(t, "testdata/0x5209_profile_tw166_giant.json")
	p, err := ParseOwnerProfile(msg[:5000])
	if err == nil {
		t.Fatal("want an error for a truncated message")
	}
	if p.Titles == nil || p.Titles.TitleId != 10700 {
		t.Errorf("titles = %+v, want kept", p.Titles)
	}
	if p.Talent != nil || p.MultiClass != nil {
		t.Errorf("later sections must be nil, got talent=%v multiClass=%v", p.Talent, p.MultiClass)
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
}

func TestParseStatSnapshot_LevelsAndType(t *testing.T) {
	msg, _ := loadFixture(t, "testdata/0x5209_profile_tw166_giant.json")
	p := ParseStatSnapshot(msg).Panel()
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
	for _, c := range mc.Classes {
		want := uint32(0)
		if c.ClassId == 10 {
			want = 140650
		}
		if c.AwakeningExp != want {
			t.Errorf("class %d awakening exp = %d, want %d", c.ClassId, c.AwakeningExp, want)
		}
	}
}

// Ego-weapon tags seen on live v175 snapshots: 0x08 carries a Float, 0x0B a Byte.
func TestParseOwnerProfile_EgoTags(t *testing.T) {
	t.Run("0x08", func(t *testing.T) { testEgoTag(t, 0x08, NewMessageElemFloat(1.5)) })
	t.Run("0x0B", func(t *testing.T) { testEgoTag(t, 0x0B, NewMessageElemByte(1)) })
}

func testEgoTag(t *testing.T, value uint16, payload IMessageElem) {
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
	msg = append(msg, NewMessageElemShort(value), payload)
	msg = append(msg, old[tag+1:]...)
	p, err := ParseOwnerProfile(asV175(t, msg, nil))
	if err != nil {
		t.Fatalf("ParseOwnerProfile: %v", err)
	}
	if p.MultiClass == nil || p.MultiClass.CurrentClassId != 10 {
		t.Errorf("multiClass = %+v, want current 10", p.MultiClass)
	}
}
