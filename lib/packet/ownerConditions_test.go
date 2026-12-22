package packet

import (
	"reflect"
	"testing"
)

// withKeywordsAndConditions rewrites the CKeyword and CConditionMgr rows of the
// giant fixture with synthetic ones; it returns where CKeyword starts.
func withKeywordsAndConditions(t *testing.T, keywords []uint16, conds []OwnerCondition) (Message, int) {
	t.Helper()
	msg, _ := loadFixture(t, "testdata/0x5209_profile_tw166_giant.json")
	w := &profileWalker{msg: msg}
	w.skip("bq")
	w.parameter()
	w.titleMgr(&OwnerProfile{})
	w.skip("qSqhb")
	w.optionWeapon()
	w.skip("iii")
	w.items()
	keywordAt := w.i
	w.each(int(w.u16()), func() { w.skip("h") })
	keywordEnd := w.i
	w.skillMgr()
	w.skip("bSbibibbbqqibbiiiibb")
	condAt := w.i
	w.each(int(w.u32()), func() { w.skip("iqSqSS") })
	condEnd := w.i
	if w.err != nil {
		t.Fatal(w.err)
	}

	out := append(Message(nil), msg[:keywordAt]...)
	out = append(out, NewMessageElemShort(uint16(len(keywords))))
	for _, k := range keywords {
		out = append(out, NewMessageElemShort(k))
	}
	out = append(out, msg[keywordEnd:condAt]...)
	out = append(out, NewMessageElemInt(uint32(len(conds))))
	for _, c := range conds {
		out = append(out, NewMessageElemInt(c.Id), NewMessageElemLong(c.Expiry), NewMessageElemString(c.Params),
			NewMessageElemLong(1), NewMessageElemString(""), NewMessageElemString(""))
	}
	return append(out, msg[condEnd:]...), keywordAt
}

func TestParseOwnerProfile_Blessing(t *testing.T) {
	for _, c := range []struct {
		name     string
		keywords []uint16
		want     uint8
	}{
		{"no keywords", nil, 0},
		{"no stage", []uint16{5, 17397, 17402}, 0},
		{"highest stage", []uint16{17398, 17400, 17399, 17402}, 3},
		{"stage 4", []uint16{17401}, 4},
	} {
		t.Run(c.name, func(t *testing.T) {
			msg, _ := withKeywordsAndConditions(t, c.keywords, nil)
			p, err := ParseOwnerProfile(msg)
			if err != nil {
				t.Fatal(err)
			}
			if p.Blessing == nil || *p.Blessing != c.want {
				t.Errorf("blessing = %v, want %d", p.Blessing, c.want)
			}
		})
	}
}

func TestParseOwnerProfile_Conditions(t *testing.T) {
	want := []OwnerCondition{{Id: 7, Params: "A:4:1;", Expiry: 99}, {Id: 3, Expiry: 0xFFFFFFFFFFFFFFFF}}
	msg, _ := withKeywordsAndConditions(t, nil, want)
	p, err := ParseOwnerProfile(msg)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(p.Conditions, want) {
		t.Errorf("conditions = %+v, want %+v", p.Conditions, want)
	}

	msg, _ = withKeywordsAndConditions(t, nil, nil)
	p, err = ParseOwnerProfile(msg)
	if err != nil {
		t.Fatal(err)
	}
	if p.Conditions == nil || len(p.Conditions) != 0 {
		t.Errorf("no conditions = %#v, want empty", p.Conditions)
	}
}

func TestParseOwnerProfile_BlessingAndConditionsNotReached(t *testing.T) {
	msg, keywordAt := withKeywordsAndConditions(t, []uint16{17398}, []OwnerCondition{{Id: 7}})
	p, _ := ParseOwnerProfile(msg[:keywordAt+1])
	if p.Blessing != nil || p.Conditions != nil {
		t.Errorf("blessing=%v conditions=%v, want nil", p.Blessing, p.Conditions)
	}
}
