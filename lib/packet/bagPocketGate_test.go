package packet

import "testing"

func TestParseItemRecord_NonIBORBagPocketIsZero(t *testing.T) {
	info := make([]byte, 80)
	le.PutUint32(info[0:], 2)
	le.PutUint32(info[4:], 86038)
	ext := make([]byte, 144)
	le.PutUint32(ext[12:], 2000)
	rec := Message{
		NewMessageElemLong(1), NewMessageElemByte(2),
		NewMessageElemBin(info), NewMessageElemBin(ext),
		NewMessageElemString("OWNER:4:1;"), NewMessageElemString(""),
	}
	it, _, ok := ParseItemRecordAt(rec, 0)
	if !ok || it.BagPocket != 0 {
		t.Fatalf("ok=%v BagPocket=%d want 0", ok, it.BagPocket)
	}
}
