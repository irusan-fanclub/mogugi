package packet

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
