package packet

import (
	"encoding/binary"
	"reflect"
	"testing"
)

// effectRecord is a synthetic 40-byte prefix effect with the condition at @32 and @36.
func effectRecord(fn uint8, a, b uint16) []byte {
	rec := make([]byte, 40)
	binary.LittleEndian.PutUint16(rec[12:], 16) // param code
	binary.LittleEndian.PutUint16(rec[14:], 5)  // value
	rec[32] = fn
	binary.LittleEndian.PutUint16(rec[36:], a)
	binary.LittleEndian.PutUint16(rec[38:], b)
	return rec
}

func TestParseEffectBin_Condition(t *testing.T) {
	for _, c := range []struct {
		name string
		fn   uint8
		a, b uint16
		rank uint32
	}{
		{"none", 10, 0, 0, 0},
		{"skill rank", 14, 10015, 0x0600, 6},
		{"param at least", 6, 40, 200, 0},
		{"param at most", 7, 40, 0x0105, 1},
		{"another function, same id as a skill", 35, 10015, 3, 0},
	} {
		t.Run(c.name, func(t *testing.T) {
			_, got, ok := parseEffectBin(effectRecord(c.fn, c.a, c.b))
			want := EnchantEffect{Code: 16, Value: 5, CondSkill: uint32(c.a), CondRank: c.rank, Func: c.fn, A: c.a, B: c.b}
			if !ok || got != want {
				t.Errorf("got %+v, want %+v", got, want)
			}
		})
	}
}

func TestParseItem_ArtisanUpgradeFireEffects(t *testing.T) {
	line := func(kind uint32, code uint8, value int16) []byte {
		return extraEffectBin(kind, 0, code, uint16(value), 0, 0, 0)
	}
	escaped := func(kind uint32) []byte {
		rec := line(kind, 254, 7)
		rec[13] = 3 // value kind, not part of the code
		binary.LittleEndian.PutUint32(rec[20:], 70000)
		return rec
	}
	conditional := line(6, 14, 22)
	conditional[32] = 6
	binary.LittleEndian.PutUint16(conditional[36:], 40)
	binary.LittleEndian.PutUint16(conditional[38:], 200)

	info := make([]byte, 80)
	msg := Message{
		NewMessageElemLong(0x1234), NewMessageElemByte(2),
		NewMessageElemBin(info), NewMessageElemBin(make([]byte, 144)),
		NewMessageElemString(""), NewMessageElemString(""),
		NewMessageElemByte(9),
	}
	for _, rec := range [][]byte{
		line(6, 22, 9), conditional, line(3, 16, -12), escaped(3), line(5, 16, 8),
		escaped(5), escaped(6), line(2, 27, 1), make([]byte, 40),
	} {
		msg = append(msg, NewMessageElemBin(rec))
	}
	it, _, ok := parseItemAt(msg, 0)
	if !ok {
		t.Fatal("no item")
	}
	escape := EnchantEffect{Code: 70000, Value: 7}
	for _, c := range []struct {
		name      string
		got, want []EnchantEffect
	}{
		{"artisan", it.ArtisanEffects, []EnchantEffect{
			{Code: 22, Value: 9},
			{Code: 14, Value: 22, CondSkill: 40, Func: 6, A: 40, B: 200},
			escape,
		}},
		{"upgrade", it.UpgradeEffects, []EnchantEffect{{Code: 16, Value: -12}, escape}},
		{"fire", it.FireEffects, []EnchantEffect{{Code: 16, Value: 8}, escape}},
		{"prefix", it.PrefixEffects, nil}, // the all-zero record is no line
		{"suffix", it.SuffixEffects, nil},
		{"bless", it.BlessEffects, nil},
		{"relic", it.RelicEffects, nil},
	} {
		if !reflect.DeepEqual(c.got, c.want) {
			t.Errorf("%s=%+v, want %+v", c.name, c.got, c.want)
		}
	}
}

// Codes above 253 are escaped, as 265 (critical damage) of the holy water 72025.
func TestParseEffectBin_EscapedCode(t *testing.T) {
	for _, kind := range []uint32{0, 1, 3, 5, 6, 10} {
		b := make([]byte, 40)
		le.PutUint32(b, kind)
		b[12] = 254
		le.PutUint16(b[14:], 4)
		le.PutUint32(b[20:], 265)
		if k, e, ok := parseEffectBin(b); !ok || k != kind || e.Code != 265 || e.Value != 4 {
			t.Errorf("kind %d: got %d %+v %v, want code 265 value 4", kind, k, e, ok)
		}
		b[12] = 16
		if _, e, _ := parseEffectBin(b); e.Code != 16 {
			t.Errorf("kind %d: code = %d, want 16 without the escape", kind, e.Code)
		}
	}
}
