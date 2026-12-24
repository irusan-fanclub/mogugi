package packet

import (
	"reflect"
	"testing"
)

// extraSetTail is what follows the ogham list, up to a few elements past the set in use.
func extraSetTail(active uint32) Message {
	b, i, q := NewMessageElemByte, NewMessageElemInt, NewMessageElemLong
	return Message{
		b(0), q(0), i(0), i(0xFFFFFFFF), i(0), b(45), b(0), q(0), NewMessageElemString(""), b(0), b(0), q(63938530800000),
		i(active), i(3), i(2), b(1),
	}
}

func TestParseOwnerProfile_ExtraSet(t *testing.T) {
	const off = 0xFFFFFFFF
	for _, c := range []struct {
		name string
		tail Message
		want int32 // -2 = unread
	}{
		{"first set", extraSetTail(0), 0},
		{"last set", extraSetTail(19), 19},
		{"off", extraSetTail(off), -1},
		{"past the last set", extraSetTail(20), -2},
		{"below off", extraSetTail(off - 1), -2},
		{"cut before it", extraSetTail(3)[:12], -2},
		{"other layout", append(Message{NewMessageElemInt(0)}, extraSetTail(3)...), -2},
	} {
		t.Run(c.name, func(t *testing.T) {
			p, err := ParseOwnerProfile(withOgham(t, append(oghamTail(oghamSample...), c.tail...)))
			if err != nil || p.Ogham == nil {
				t.Fatalf("earlier sections lost: err=%v ogham=%v", err, p.Ogham)
			}
			got := int32(-2)
			if p.ExtraSet != nil {
				got = *p.ExtraSet
			}
			if got != c.want {
				t.Errorf("extra set = %d, want %d", got, c.want)
			}
		})
	}
}

func TestParseExtraSetSwitch(t *testing.T) {
	b, i := NewMessageElemByte, NewMessageElemInt
	const off = 0xFFFFFFFF
	for _, c := range []struct {
		name string
		msg  Message
		want int32
		ok   bool
	}{
		{"to another set", Message{b(1), i(7), b(1), i(8)}, 7, true},
		{"from off", Message{b(1), i(0), b(0), i(off)}, 0, true},
		{"the set in use turns it off", Message{b(1), i(4), b(1), i(4)}, -1, true},
		{"refused", Message{b(0)}, 0, false},
		{"out of range", Message{b(1), i(20), b(1), i(8)}, 0, false},
		{"old out of range", Message{b(1), i(3), b(1), i(40)}, 0, false},
		{"short", Message{b(1), i(3)}, 0, false},
		{"empty", nil, 0, false},
	} {
		if got, ok := ParseExtraSetSwitch(c.msg); got != c.want || ok != c.ok {
			t.Errorf("%s: got %d %v, want %d %v", c.name, got, ok, c.want, c.ok)
		}
	}
}

func TestParseExtraSetTitles(t *testing.T) {
	set := func(key string, value IMessageElem) Message {
		return Message{NewMessageElemByte(1), NewMessageElemString(key), NewMessageElemByte(3), value}
	}
	msg := Message{NewMessageElemByte(1), NewMessageElemShort(6)}
	msg = append(msg, set("OTHER", NewMessageElemString("MCAET1_1"))...)
	msg = append(msg, set("MCAET1_0", NewMessageElemInt(101))...)
	msg = append(msg, NewMessageElemByte(0), NewMessageElemString("MCAET2_0")) // removed
	msg = append(msg, set("MCAET2_19", NewMessageElemInt(201))...)
	msg = append(msg, set("MCAET1_20", NewMessageElemInt(5))...)
	msg = append(msg, set("MCAET1_x", NewMessageElemInt(5))...)
	want := []ExtraSetTitleChange{{Set: 0, TitleId: 101}, {Set: 0, Option: true}, {Set: 19, Option: true, TitleId: 201}}
	if got := ParseExtraSetTitles(msg); !reflect.DeepEqual(got, want) {
		t.Errorf("got %+v", got)
	}
	for i := range msg { // cut anywhere: no panic
		ParseExtraSetTitles(msg[:i])
	}
}
