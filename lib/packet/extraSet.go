package packet

import (
	"strconv"
	"strings"
)

// ExtraSetItemID is the switch item of an extra equipment set (額外裝備欄),
// one for each unlocked set.
const ExtraSetItemID = 86038

// MaxExtraSets is the number of extra equipment sets in the client.
const MaxExtraSets = 20

// extraSetIndex reads a set number: 0-19, or -1 for off.
func extraSetIndex(v uint32) (int32, bool) {
	n := int32(v)
	return n, n >= -1 && n < MaxExtraSets
}

// extraSet walks from the end of the ogham list to the extra equipment set in
// use; nil when the layout does not match. See iruneko extra-equipment.md.
func (w *profileWalker) extraSet() *int32 {
	w.skip("bqiiibbqSbbq")
	n, ok := extraSetIndex(w.u32())
	if w.err != nil || !ok {
		return nil
	}
	return &n
}

// ParseExtraSetSwitch reads a successful 0xAC8F (Byte 1, Int new, Byte, Int
// old) and returns the set now in use. Switching to the set in use turns it off.
func ParseExtraSetSwitch(msg Message) (int32, bool) {
	w := &profileWalker{msg: msg}
	if w.u8() != 1 {
		return 0, false // refused
	}
	to, ok := extraSetIndex(w.u32())
	w.u8()
	from, fromOk := extraSetIndex(w.u32())
	if w.err != nil || !ok || !fromOk {
		return 0, false
	}
	if to == from {
		return -1, true
	}
	return to, true
}

// Titles of an extra equipment set, by its number; both 0 = it has none and
// switching keeps the worn ones, else a 0 takes that title off.
const (
	extraSetTitleKey       = "MCAET1_"
	extraSetOptionTitleKey = "MCAET2_"
)

// ExtraSetTitleChange is one stored title of an extra equipment set.
type ExtraSetTitleChange struct {
	Set     int
	Option  bool // the second title
	TitleId uint32
}

// ParseExtraSetTitles reads the titles of the sets from a 0x21208: Byte bag,
// Short count, then count times Byte op, String key and for op 1 Byte type, value.
func ParseExtraSetTitles(msg Message) []ExtraSetTitleChange {
	var out []ExtraSetTitleChange
	for i := 2; i+1 < len(msg); i += 2 {
		op, okOp := msg[i].Data().(uint8)
		key, okKey := msg[i+1].Data().(string)
		if !okOp || !okKey {
			return out
		}
		var value uint32
		if op == 1 {
			if i+3 >= len(msg) {
				return out
			}
			value, _ = msg[i+3].Data().(uint32)
			i += 2
		}
		number, option := strings.CutPrefix(key, extraSetOptionTitleKey)
		if !option {
			var first bool
			if number, first = strings.CutPrefix(key, extraSetTitleKey); !first {
				continue
			}
		}
		if n, err := strconv.Atoi(number); err == nil && n >= 0 && n < MaxExtraSets {
			out = append(out, ExtraSetTitleChange{Set: n, Option: option, TitleId: value})
		}
	}
	return out
}
