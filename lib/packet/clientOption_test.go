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

func TestParseExtraSetNames(t *testing.T) {
	id, names, err := ParseExtraSetNames(clientOptionMessage(7,
		`<client_options><aess x="1"><aesTab index="0" name="音樂" lock="511" echo="1"/><aesTab name="A&amp;B>C" index="19"/>`+
			`<aesTab index="3" name=""/><aesTab index="20" name="多"/><aesTab name="無"/></aess></client_options>`))
	if want := map[int]string{0: "音樂", 19: "A&B>C"}; err != nil || id != 7 || !reflect.DeepEqual(names, want) {
		t.Fatalf("id=%d names=%v err=%v", id, names, err)
	}
	if _, names, err := ParseExtraSetNames(clientOptionMessage(7, `<client_options/>`)); err != nil || len(names) != 0 {
		t.Fatalf("no names: %v, %v", names, err)
	}
	if _, _, err := ParseExtraSetNames(clientOptionBody(7, "abc")); err == nil {
		t.Fatal("a bad body was read")
	}
}
