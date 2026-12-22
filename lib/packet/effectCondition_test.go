package packet

import (
	"encoding/binary"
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
