package app

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/irusan-fanclub/mogugi/lib/packet"
)

func TestEffectConditionInJSON(t *testing.T) {
	line := func(fn uint8) packet.EnchantEffect {
		return packet.EnchantEffect{Code: 16, Value: 5, CondSkill: 10015, CondRank: 6, Func: fn, A: 10015, B: 0x0600}
	}
	item := indexItemFromInventory(packet.InventoryItem{
		PrefixEffects: []packet.EnchantEffect{line(14), line(10), line(35)},
		SuffixEffects: []packet.EnchantEffect{line(14)},
		BlessEffects:  []packet.EnchantEffect{line(14)},
		RelicEffects:  []packet.EnchantEffect{line(14)},
	})
	got, err := json.Marshal(item.PrefixEffects)
	if err != nil {
		t.Fatal(err)
	}
	const base = `{"code":16,"value":5,"condSkill":10015,"condRank":6`
	want := "[" + base + `,"cond":{"func":14,"a":10015,"b":1536}},` + base + `},` +
		base + `,"cond":{"func":35,"a":10015,"b":1536}}]`
	if string(got) != want {
		t.Errorf("got %s\nwant %s", got, want)
	}
	for _, list := range [][]IndexEnchantEffect{item.SuffixEffects, item.BlessEffects, item.RelicEffects} {
		if len(list) != 1 || list[0].Cond == nil {
			t.Errorf("cond lost: %+v", list)
		}
	}
	// The database text keeps its four fields.
	if s := encodeIndexEffects(item.PrefixEffects[:1]); s != "16:5:10015:6" {
		t.Errorf("stored as %q", s)
	}
	if stored := decodeEffects("16:5:10015:6"); stored[0].Cond != nil {
		t.Errorf("read back with cond %+v", stored[0].Cond)
	}
}

func TestArtisanUpgradeFireEffectsInJSON(t *testing.T) {
	item := indexItemFromInventory(packet.InventoryItem{
		ArtisanEffects: []packet.EnchantEffect{{Code: 22, Value: 9, Func: 10}},
		UpgradeEffects: []packet.EnchantEffect{{Code: 16, Value: -12, Func: 6, A: 40, B: 200}},
		FireEffects:    []packet.EnchantEffect{{Code: 70000, Value: 8, Func: 10}},
	})
	got, err := json.Marshal(item)
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		`"artisanEffects":[{"code":22,"value":9}]`,
		`"upgradeEffects":[{"code":16,"value":-12,"cond":{"func":6,"a":40,"b":200}}]`,
		`"fireEffects":[{"code":70000,"value":8}]`,
	} {
		if !strings.Contains(string(got), want) {
			t.Errorf("missing %s in %s", want, got)
		}
	}
	empty, err := json.Marshal(indexItemFromInventory(packet.InventoryItem{}))
	if err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{"artisanEffects", "upgradeEffects", "fireEffects"} {
		if strings.Contains(string(empty), key) {
			t.Errorf("empty item has %s: %s", key, empty)
		}
	}
}

func TestSpecialUpgradeInJSON(t *testing.T) {
	encode := func(it packet.InventoryItem) string {
		got, err := json.Marshal(indexItemFromInventory(it))
		if err != nil {
			t.Fatal(err)
		}
		return string(got)
	}
	got := encode(packet.InventoryItem{Special: &packet.SpecialUpgrade{Type: 1024, Level: 7}})
	if want := `"special":{"type":1024,"level":7}`; !strings.Contains(got, want) {
		t.Errorf("missing %s in %s", want, got)
	}
	if got := encode(packet.InventoryItem{}); strings.Contains(got, "special") {
		t.Errorf("item without a special upgrade: %s", got)
	}
}
