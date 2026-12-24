package packet

import (
	"bytes"
	"compress/zlib"
	"encoding/binary"
	"encoding/hex"
	"fmt"
	"reflect"
	"testing"
	"unicode/utf16"
)

func clientOptionMessage(id uint64, xml string) Message {
	var raw, packed bytes.Buffer
	_ = binary.Write(&raw, binary.LittleEndian, utf16.Encode([]rune(xml)))
	z := zlib.NewWriter(&packed)
	_, _ = z.Write(raw.Bytes())
	_ = z.Close()
	return clientOptionBody(id, fmt.Sprintf("%d;%s", raw.Len(), hex.EncodeToString(packed.Bytes())))
}

func clientOptionBody(id uint64, content string) Message {
	return Message{NewMessageElemLong(id), NewMessageElemString(content)}
}

func TestParseMagicCircleSets(t *testing.T) {
	id, sets, err := ParseMagicCircleSets(clientOptionMessage(7,
		`<client_options><interface_layout><other id0="9|9|9"/><mcsetlist id0="a1|0|ff" id1="0|0|0" id2="0|0|0" id3="0|b|0"/></interface_layout></client_options>`))
	if err != nil || id != 7 {
		t.Fatalf("id=%d err=%v", id, err)
	}
	if want := (MagicCircleSets{{0xa1, 0, 0xff}, {}, {}, {0, 0xb, 0}}); sets != want {
		t.Fatalf("sets=%v want %v", sets, want)
	}
}

func TestParseMagicCircleSetsRejectsBadBodies(t *testing.T) {
	for name, msg := range map[string]Message{
		"empty":     {},
		"no node":   clientOptionMessage(7, `<client_options/>`),
		"no prefix": clientOptionBody(7, "abc"),
		"not hex":   clientOptionBody(7, "4;zz"),
		"not zlib":  clientOptionBody(7, "4;00112233"),
		"two cells": clientOptionMessage(7, `<mcsetlist id0="1|2"/>`),
		"bad cell":  clientOptionMessage(7, `<mcsetlist id0="1|x|0"/>`),
	} {
		if _, _, err := ParseMagicCircleSets(msg); err == nil {
			t.Errorf("%s: no error", name)
		}
	}
}

func TestParseExtraSetOptions(t *testing.T) {
	id, sets, err := ParseExtraSetOptions(clientOptionMessage(7,
		`<client_options><aess x="1"><aesTab index="0" name="音樂" lock="96" echo="5"/><aesTab name="A&amp;B>C" index="19"/>`+
			`<aesTab index="3" name="" lock="65535" echo="65535"/><aesTab index="4" lock="0" echo="x"/>`+
			`<aesTab index="20" name="多"/><aesTab name="無"/></aess></client_options>`))
	bits := func(n int) *int { return &n }
	want := map[int]ExtraSetOption{
		0: {Name: "音樂", Slots: bits(96), EchoSlots: bits(5)}, 19: {Name: "A&B>C"},
		3: {Slots: bits(511), EchoSlots: bits(7)}, 4: {Slots: bits(0)},
	}
	if err != nil || id != 7 || !reflect.DeepEqual(sets, want) {
		t.Fatalf("id=%d sets=%+v err=%v", id, sets, err)
	}
	if _, sets, err := ParseExtraSetOptions(clientOptionMessage(7, `<client_options/>`)); err != nil || len(sets) != 0 {
		t.Fatalf("no sets: %v, %v", sets, err)
	}
	if _, _, err := ParseExtraSetOptions(clientOptionBody(7, "abc")); err == nil {
		t.Fatal("a bad body was read")
	}
}
