package packet

import "testing"

func TestParseItemRecord_BagPocket(t *testing.T) {
	info := make([]byte, 80)
	le.PutUint32(info[0:], 2)
	le.PutUint32(info[4:], 5500008)
	ext := make([]byte, 144)
	le.PutUint32(ext[12:], 102)
	rec := Message{
		NewMessageElemLong(1), NewMessageElemByte(2),
		NewMessageElemBin(info), NewMessageElemBin(ext),
		NewMessageElemString("IBOR:4:7;"), NewMessageElemString(""),
	}
	it, _, ok := ParseItemRecordAt(rec, 0)
	if !ok || it.BagPocket != 102 {
		t.Fatalf("ok=%v BagPocket=%d want 102", ok, it.BagPocket)
	}
	snap, err := ParseEntitySnapshot(append(Message{NewMessageElemString("x")}, rec...))
	if err != nil || len(snap.Items) != 1 || snap.Items[0].BagPocket != 102 {
		t.Fatalf("snapshot: err=%v items=%+v", err, snap.Items)
	}
}
