package packet

import (
	"reflect"
	"testing"
)

func TestParseItemInfo(t *testing.T) {
	info := make([]byte, 80)
	le.PutUint32(info[0:], 2)     // rec_type = main
	le.PutUint32(info[4:], 40026) // ItemId
	le.PutUint32(info[36:], 5)    // Quantity
	le.PutUint32(info[44:], 3)    // PosX
	le.PutUint32(info[48:], 1)    // PosY

	got, err := parseItemInfo(info)
	if err != nil {
		t.Fatalf("parseItemInfo: %v", err)
	}
	// InventoryItem has slices, so no direct ==; compare the fields
	// parseItemInfo fills one by one.
	if got.ItemID != 40026 || got.Qty != 5 || got.Container != "main" || got.PosX != 3 || got.PosY != 1 {
		t.Fatalf("got %+v", got)
	}
}

func TestParseItemInfo_ContainerMapping(t *testing.T) {
	// pocket id: 2=main, pet special cases 20/86/100/101, small=worn equip
	// slot, rest=bag.
	cases := map[uint32]string{2: "main", 20: "pet_equip", 86: "pet_bag", 100: "pet_subbag", 101: "pet_subbag",
		5: "equip", 6: "equip", 13: "equip", 23: "quest", 61: "bag", 999: "bag"}
	for rec, want := range cases {
		info := make([]byte, 80)
		le.PutUint32(info[0:], rec)
		got, err := parseItemInfo(info)
		if err != nil {
			t.Fatalf("rec=%d: %v", rec, err)
		}
		if got.Container != want {
			t.Fatalf("rec=%d container=%q want %q", rec, got.Container, want)
		}
	}
}

func TestParseItemInfo_TooShort(t *testing.T) {
	if _, err := parseItemInfo(make([]byte, 50)); err == nil {
		t.Fatal("expected error for short Item.Info")
	}
}

func TestParseExtStats_SignedFields(t *testing.T) {
	ext := func(balance, critical int8, protection int16) []byte {
		b := make([]byte, 144)
		b[36], b[37] = byte(balance), byte(critical)
		le.PutUint16(b[44:], uint16(protection))
		le.PutUint16(b[46:], 800) // EffectiveRange, the neighbouring field
		return b
	}
	for _, c := range []struct{ balance, critical, protection int32 }{
		{0, 0, 0},
		{-5, -2, -3},
	} {
		var it InventoryItem
		parseExtStats(ext(int8(c.balance), int8(c.critical), int16(c.protection)), &it)
		if it.Balance != c.balance || it.Critical != c.critical || it.Protection != c.protection {
			t.Errorf("balance/critical/protection = %d/%d/%d, want %d/%d/%d",
				it.Balance, it.Critical, it.Protection, c.balance, c.critical, c.protection)
		}
	}
}

func TestParseItemInfo_SpecialUpgrade(t *testing.T) {
	info := func(size int, level uint32, typ uint32) []byte {
		b := make([]byte, 80)
		le.PutUint32(b[68:], level)
		le.PutUint32(b[72:], typ)
		return b[:size]
	}
	for _, c := range []struct {
		name string
		info []byte
		want *SpecialUpgrade
	}{
		{"level and type", info(80, 7, 1024), &SpecialUpgrade{Type: 1024, Level: 7}},
		{"junk above the type", info(80, 3, 0xabcd0200), &SpecialUpgrade{Type: 512, Level: 3}},
		{"unknown type", info(80, 2, 9), &SpecialUpgrade{Type: 9, Level: 2}},
		{"level 0", info(80, 0, 256), nil},
		{"just long enough", info(74, 1, 256), &SpecialUpgrade{Type: 256, Level: 1}},
		{"type cut off", info(73, 1, 256), nil},
		{"shortest accepted", info(52, 1, 256), nil},
	} {
		got, err := parseItemInfo(c.info)
		if err != nil {
			t.Fatalf("%s: %v", c.name, err)
		}
		if !reflect.DeepEqual(got.Special, c.want) {
			t.Errorf("%s: special=%+v, want %+v", c.name, got.Special, c.want)
		}
	}
}
