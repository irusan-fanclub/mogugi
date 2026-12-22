package packet

import "testing"

type titleRec struct {
	id    uint32
	state uint8
}

// withTitles rewrites the equipped pair and the title list of the giant
// fixture; it returns where the list's count is.
func withTitles(t *testing.T, titleId, optionId uint32, titles ...titleRec) (Message, int) {
	t.Helper()
	msg, _ := loadFixture(t, "testdata/0x5209_profile_tw166_giant.json")
	w := &profileWalker{msg: msg}
	w.skip("bq")
	w.parameter()
	at := w.i
	w.skip("iq")
	w.each(int(w.u16()), func() { w.skip("ibq") })
	end := w.i
	if w.err != nil {
		t.Fatal(w.err)
	}
	out := append(Message(nil), msg[:at]...)
	out = append(out, NewMessageElemInt(titleId), msg[at+1], NewMessageElemShort(uint16(len(titles))))
	for _, r := range titles {
		out = append(out, NewMessageElemInt(r.id), NewMessageElemByte(r.state), NewMessageElemLong(0))
	}
	out = append(out, NewMessageElemInt(optionId))
	return append(out, msg[end+1:]...), at + 2
}

func TestParseOwnerProfile_SupportRace(t *testing.T) {
	for _, c := range []struct {
		name          string
		title, option uint32
		titles        []titleRec
		want          uint8
	}{
		{"none", 0, 0, []titleRec{{9999, 1}}, 0},
		{"elf", 0, 0, []titleRec{{10053, 1}}, 1},
		{"elf, other id", 0, 0, []titleRec{{10054, 1}}, 1},
		{"giant", 0, 0, []titleRec{{10055, 1}}, 2},
		{"giant, other id", 0, 0, []titleRec{{10056, 1}}, 2},
		{"state 0 ignored", 0, 0, []titleRec{{10053, 0}, {10055, 2}}, 0},
		{"both, none equipped", 9999, 0, []titleRec{{10053, 1}, {10055, 1}}, 0},
		{"both, title decides", 10056, 0, []titleRec{{10053, 1}, {10055, 1}}, 2},
		{"both, option title decides", 9999, 10053, []titleRec{{10053, 1}, {10055, 1}}, 1},
	} {
		t.Run(c.name, func(t *testing.T) {
			msg, _ := withTitles(t, c.title, c.option, c.titles...)
			p, err := ParseOwnerProfile(msg)
			if err != nil {
				t.Fatal(err)
			}
			if p.SupportRace == nil || *p.SupportRace != c.want {
				t.Errorf("support race = %v, want %d", p.SupportRace, c.want)
			}
		})
	}
}

func TestParseOwnerProfile_SupportRaceNotRead(t *testing.T) {
	msg, at := withTitles(t, 0, 0, titleRec{10053, 1})
	p, _ := ParseOwnerProfile(msg[:at+2])
	if p.SupportRace != nil {
		t.Errorf("support race = %d, want nil", *p.SupportRace)
	}
}
