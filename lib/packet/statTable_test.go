package packet

import (
	"encoding/json"
	"math"
	"strings"
	"testing"
)

// Stat values ride the wire as float32, so compare at that precision.
func closeTo(got, want float64) bool {
	return math.Abs(got-want) < 0.01
}

// statUpdateMsg builds a 0x7530/0x7532 body: (byte type, int count) then
// count × (int statId, value).
func statUpdateMsg(count uint32, pairs ...IMessageElem) Message {
	m := Message{NewMessageElemByte(3), NewMessageElemInt(count)}
	return append(m, pairs...)
}

// 0x7530 is a delta stream: every packet carries only the stats that changed,
// as (id, value) pairs whose element type varies per stat.
func TestParseStatUpdate(t *testing.T) {
	msg := statUpdateMsg(4,
		NewMessageElemInt(31), NewMessageElemFloat(4474.96), // LifeMaxMod
		NewMessageElemInt(34), NewMessageElemFloat(2457),
		NewMessageElemInt(40), NewMessageElemShort(200), // Level
		NewMessageElemInt(65), NewMessageElemInt(82690), // AP
	)

	st := ParseStatUpdate(msg)

	for id, want := range map[uint16]float64{31: 4474.96, 34: 2457, 40: 200, 65: 82690} {
		if got := st[id]; !closeTo(got, want) {
			t.Errorf("stat %d = %v, want %v", id, got, want)
		}
	}
	if len(st) != 4 {
		t.Errorf("parsed %d stats, want 4", len(st))
	}
}

// The count field bounds the pair run; the regen lists that follow it must not
// be read as stats.
func TestParseStatUpdateStopsAtCount(t *testing.T) {
	msg := statUpdateMsg(1,
		NewMessageElemInt(40), NewMessageElemShort(200),
		NewMessageElemInt(4), NewMessageElemInt(1), // first regen entry, not a stat
	)

	st := ParseStatUpdate(msg)

	if len(st) != 1 || st[40] != 200 {
		t.Errorf("got %v, want only stat 40 = 200", st)
	}
}

// snapshotMsg builds a 0x5209 head (32 elements) plus a positional stat block;
// element 32 carries stat 28 and the ids run on consecutively up to 148.
func snapshotMsg(stats ...IMessageElem) Message {
	m := make(Message, 32)
	for i := range m {
		m[i] = NewMessageElemInt(0)
	}
	return append(m, stats...)
}

// The owner snapshot is the only packet that carries the *base* stats
// (0x7530 never resends them), positionally rather than as id/value pairs.
// Values from capture 1785411156, character 地域磨菇.
func TestParseStatSnapshot(t *testing.T) {
	msg := snapshotMsg(
		NewMessageElemFloat(8018.95), // 28 Life
		NewMessageElemFloat(13361.9), // 29
		NewMessageElemFloat(3611),    // 30 LifeMax base
		NewMessageElemFloat(4407.95), // 31 LifeMaxMod
	)

	msg[25] = NewMessageElemFloat(89557) // CombatPower, outside the block
	msg[30] = NewMessageElemInt(49460)   // cumulated level, not a block element
	msg[31] = NewMessageElemShort(10)    // age, likewise

	st := ParseStatSnapshot(msg)

	for _, id := range []uint16{26, 27} {
		if v, ok := st[id]; ok {
			t.Errorf("stat %d = %v, want absent", id, v)
		}
	}
	for id, want := range map[uint16]float64{24: 89557, 28: 8018.95, 30: 3611, 31: 4407.95} {
		if got := st[id]; !closeTo(got, want) {
			t.Errorf("stat %d = %v, want %v", id, got, want)
		}
	}
}

// The head of a real snapshot: combat power at element 25, the block at 32.
func TestParseStatSnapshotFixture(t *testing.T) {
	msg, _ := loadFixture(t, "testdata/0x5209_profile_tw166_giant.json")

	st := ParseStatSnapshot(msg)

	for id, want := range map[uint16]float64{
		StatCombatPower: 7334.25, StatLife: 6232.43, StatLevel: 200, StatCumulatedLevel: 49460,
	} {
		if got := st[id]; !closeTo(got, want) {
			t.Errorf("stat %d = %v, want %v", id, got, want)
		}
	}
}

// Ids have gaps after 148, and each element here carries its own id, so any
// shift shows. 169 is the last town, a string.
func TestParseStatSnapshotIdOrder(t *testing.T) {
	var stats []IMessageElem
	for _, r := range [][2]int{{28, 148}, {162, 162}, {164, 169}, {171, 184}, {191, 214}} {
		for id := r[0]; id <= r[1]; id++ {
			if id == 169 {
				stats = append(stats, NewMessageElemString("Uladh_Dunbarton/x/y"))
				continue
			}
			stats = append(stats, NewMessageElemFloat(float32(id)))
		}
	}
	// The extra Short and the status bytes that follow are not stats.
	stats = append(stats, NewMessageElemShort(999), NewMessageElemByte(1), NewMessageElemByte(1))

	st := ParseStatSnapshot(snapshotMsg(stats...))

	for _, id := range []uint16{148, 162, 164, 168, 171, 176, 180, 184, 191, 195, 198, 200, 201, 204, 205, 214} {
		if got := st[id]; got != float64(id) {
			t.Errorf("stat %d = %v", id, got)
		}
	}
	for _, id := range []uint16{149, 155, 163, 169, 170, 185, 190, 215} {
		if v, ok := st[id]; ok {
			t.Errorf("stat %d = %v, want absent", id, v)
		}
	}
	p := st.Panel(nil).Parts
	for name, c := range map[string]struct{ got, want [6]float64 }{
		"str":  {p.Str, [6]float64{47, 48, 60, 164, 191, 176}},
		"int":  {p.Int, [6]float64{51, 52, 62, 165, 192, 177}},
		"dex":  {p.Dex, [6]float64{49, 50, 61, 166, 193, 178}},
		"will": {p.Will, [6]float64{53, 54, 63, 167, 194, 179}},
		"luck": {p.Luck, [6]float64{55, 56, 64, 168, 195, 180}},
	} {
		if c.got != c.want {
			t.Errorf("%s = %v, want %v", name, c.got, c.want)
		}
	}
	if p.WeaponAttack.ChainBlade != [2]float64{200, 201} || p.WeaponAttack.Knuckle != [2]float64{204, 205} {
		t.Errorf("chainBlade %v knuckle %v", p.WeaponAttack.ChainBlade, p.WeaponAttack.Knuckle)
	}
}

// Panel values reconstructed from capture 1785411156 (地域磨菇, equipment
// slot 2) against the in-game character window.
func TestPanelFromStatTable(t *testing.T) {
	st := StatTable{
		StatCombatPower: 89557,
		StatLife:        8086.04, StatLifeMaxBase: 3611, StatLifeMaxMod: 4474.96,
		StatMana: 4936.65, StatManaMaxBase: 3515, StatManaMaxMod: 2457,
		StatStamina: 5245.73, StatStaminaMaxBse: 3368, StatStaminaMaxMod: 2009,
		StatLevel: 200, StatAbilityPoints: 82690,
		StatStr: 1877.75, StatDex: 1838.25, StatInt: 2394.25, StatWill: 1210.25, StatLuck: 769.25,
		StatMagicAttackMod: 131, StatDefenseMod: 84, StatProtectionMod: 45,
		StatMagicDefenseMod: 70, StatMagicProtectionMod: 40,
		StatLeftAttackMin: 260, StatLeftAttackMax: 436,
		StatRightAttackMin: 364, StatRightAttackMax: 499,
	}

	p := st.Panel(nil)

	for _, c := range []struct {
		name string
		got  float64
		want float64
	}{
		{"戰鬥力", p.CombatPower, 89557},
		{"生命上限", p.LifeMax, 8085.96},
		{"魔法上限", p.ManaMax, 5972},
		{"耐力上限", p.StaminaMax, 5377},
		{"等級", p.Level, 200},
		{"AP", p.AbilityPoints, 82690},
		{"力量base", p.Str, 1877.75},
		{"魔攻加成", p.MagicAttackMod, 131},
		{"主手攻擊最小", p.AttackMin, 364},
		{"主手攻擊最大", p.AttackMax, 499},
		{"副手攻擊最小", p.OffAttackMin, 260},
	} {
		if !closeTo(c.got, c.want) {
			t.Errorf("%s = %v, want %v", c.name, c.got, c.want)
		}
	}
	if !p.DualWield {
		t.Error("DualWield = false, want true (74-77 populated)")
	}
}

// With one weapon the dual-wield block is zeroed and the numbers move to the
// 109 block (equipment slot 3 of the same capture).
func TestPanelSingleWeapon(t *testing.T) {
	st := StatTable{
		StatAttackMin: 99, StatAttackMax: 257,
		StatInjuryMin: 35, StatInjuryMax: 60,
		StatCritical: 71, StatBalance: 72,
		StatLeftAttackMin: 0, StatRightAttackMax: 0,
	}

	p := st.Panel(nil)

	if p.DualWield {
		t.Error("DualWield = true, want false")
	}
	if !closeTo(p.AttackMin, 99) || !closeTo(p.AttackMax, 257) {
		t.Errorf("攻擊 = %v~%v, want 99~257", p.AttackMin, p.AttackMax)
	}
	if !closeTo(p.InjuryMin, 35) || !closeTo(p.Critical, 71) || !closeTo(p.Balance, 72) {
		t.Errorf("傷口/爆擊/平衡 = %v/%v/%v, want 35/71/72", p.InjuryMin, p.Critical, p.Balance)
	}
	if p.OffAttackMax != 0 {
		t.Errorf("OffAttackMax = %v, want 0", p.OffAttackMax)
	}
}

func statLimitsMsg(count uint32, values ...uint16) Message {
	m := Message{NewMessageElemInt(count)}
	for _, v := range values {
		m = append(m, NewMessageElemShort(v))
	}
	return m
}

func TestParseStatLimits(t *testing.T) {
	values := []uint16{2375, 2376, 2377, 950, 951, 952, 953, 954, 14, 4}

	got, ok := ParseStatLimits(statLimitsMsg(10, values...))

	want := StatLimits{Life: 2375, Mana: 2376, Stamina: 2377,
		Str: 950, Int: 951, Dex: 952, Will: 953, Luck: 954, Critical: 14, Balance: 4}
	if !ok || got != want {
		t.Fatalf("got %+v ok=%v, want %+v", got, ok, want)
	}
	for name, msg := range map[string]Message{
		"empty":      {},
		"count 9":    statLimitsMsg(9, values...),
		"short body": statLimitsMsg(10, values[:9]...),
		"wrong type": append(statLimitsMsg(10, values[:9]...), NewMessageElemInt(4)),
	} {
		if _, ok := ParseStatLimits(msg); ok {
			t.Errorf("%s: accepted", name)
		}
	}
}

// Every id carries its own number, so a swapped slot shows.
func TestPanelParts(t *testing.T) {
	st := StatTable{statFromSnapshot: 1}
	for _, id := range []uint16{
		30, 33, 36, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 60, 61, 62, 63, 64,
		66, 67, 68, 69, 86, 87, 91, 92, 93, 94, 95, 96, 97, 98, 99, 109, 113, 114, 116, 117, 110, 115, 118, 119, 120, 123, 124, 127, 128,
		131, 132, 135, 136, 137, 138, 164, 165, 166, 167, 168, 176, 177, 178, 179, 180,
		191, 192, 193, 194, 195, 200, 201, 204, 205,
	} {
		st[id] = float64(id)
	}

	p := st.Panel(nil)

	want := PanelParts{
		AttackMin: [4]float64{66, 67, 109, 119},
		AttackMax: [4]float64{68, 69, 110, 120},
		Balance:   [3]float64{97, 98, 118},

		Defense:         [3]float64{95, 96, 117},
		Protection:      [3]float64{93, 94, 116},
		MagicDefense:    [2]float64{86, 113},
		MagicProtection: [2]float64{87, 114},
		ArmorPierce:     [1]float64{99},
		CritRate:        [3]float64{91, 92, 115},

		Str:  [6]float64{47, 48, 60, 164, 191, 176},
		Int:  [6]float64{51, 52, 62, 165, 192, 177},
		Dex:  [6]float64{49, 50, 61, 166, 193, 178},
		Will: [6]float64{53, 54, 63, 167, 194, 179},
		Luck: [6]float64{55, 56, 64, 168, 195, 180},
		Base: BaseParts{Life: 30, Mana: 33, Stamina: 36, Defense: 95, Protection: 93},
		WeaponAttack: WeaponAttackParts{
			Melee: [2]float64{119, 120}, Range: [2]float64{123, 124},
			DualGun: [2]float64{127, 128}, Shuriken: [2]float64{131, 132},
			CombatTalent: [2]float64{135, 136}, ArcheryTalent: [2]float64{137, 138},
			ChainBlade: [2]float64{200, 201}, Knuckle: [2]float64{204, 205},
		},
	}
	if p.Parts == nil || *p.Parts != want {
		t.Fatalf("parts = %+v, want %+v", p.Parts, want)
	}
	if p.Limits != nil {
		t.Errorf("limits = %+v, want nil", p.Limits)
	}
}

// Short stats arrive unsigned on the wire: 65531 is -5.
func TestPanelPartsSigned(t *testing.T) {
	st := StatTable{statFromSnapshot: 1}
	for _, id := range []uint16{66, 69, 95, 96, 98, 109, 117, 120, 205} {
		st[id] = 65531
	}

	panel := st.Panel(nil)
	p := panel.Parts
	if panel.DefenseMod != -5 {
		t.Errorf("defenseMod = %v, want -5", panel.DefenseMod)
	}

	for name, got := range map[string]float64{
		"66": p.AttackMin[0], "69": p.AttackMax[1], "95": p.Base.Defense, "98": p.Balance[1],
		"96": p.Defense[1], "117": p.Defense[2], "109": p.AttackMin[2], "120": p.WeaponAttack.Melee[1], "205": p.WeaponAttack.Knuckle[1],
	} {
		if got != -5 {
			t.Errorf("stat %s = %v, want -5", name, got)
		}
	}
}

func TestPanelPartsAndLimitsPresence(t *testing.T) {
	limits := &StatLimits{Str: 950}
	if p := (StatTable{StatLevel: 200, StatStr: 10}).Panel(limits); p.Parts != nil {
		t.Errorf("parts without a snapshot = %+v, want nil", p.Parts)
	}
	dual := StatTable{statFromSnapshot: 1, StatRightAttackMax: 499, StatLeftAttackMax: 436, 119: 14}
	p := dual.Panel(limits)
	if !p.DualWield || p.Parts == nil || p.Parts.WeaponAttack.Melee[0] != 14 {
		t.Errorf("dual wield parts = %+v", p.Parts)
	}
	if p.Limits == nil || p.Limits.Str != 950 {
		t.Errorf("limits = %+v", p.Limits)
	}

	raw, err := json.Marshal((StatTable{}).Panel(nil))
	if err != nil {
		t.Fatal(err)
	}
	var fields map[string]any
	if err := json.Unmarshal(raw, &fields); err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{"parts", "limits"} {
		if v, ok := fields[key]; !ok || v != nil {
			t.Errorf("%s = %v (present %v), want null", key, v, ok)
		}
	}
	for key := range fields {
		if strings.HasSuffix(key, "Total") || strings.HasPrefix(key, "gearAttack") {
			t.Errorf("unexpected field %s", key)
		}
	}
}

// Deltas alone leave unsent stats unknown, even once a level-up names the level.
func TestPanelPartsNeedASnapshot(t *testing.T) {
	delta := ParseStatUpdate(statUpdateMsg(2,
		NewMessageElemInt(40), NewMessageElemShort(200),
		NewMessageElemInt(48), NewMessageElemFloat(7)))
	only := StatTable{}
	only.Merge(delta)
	if p := only.Panel(nil); p.Parts != nil {
		t.Fatalf("parts from deltas alone = %+v", p.Parts)
	}

	stats := make([]IMessageElem, 47-28+1)
	for i := range stats {
		stats[i] = NewMessageElemFloat(100)
	}
	st := StatTable{}
	st.Merge(ParseStatSnapshot(snapshotMsg(stats...)))
	st.Merge(delta)
	p := st.Panel(nil)
	if p.Parts == nil || p.Parts.Str[0] != 100 || p.Parts.Str[1] != 7 {
		t.Fatalf("parts after snapshot and delta = %+v", p.Parts)
	}
}

// 99 is a Short, and a delta must reach the parts like any other stat.
func TestPanelPartsArmorPierceUpdate(t *testing.T) {
	st := StatTable{statFromSnapshot: 1, 99: 40}
	st.Merge(StatTable{99: 65531})
	if got := st.Panel(nil).Parts.ArmorPierce; got != [1]float64{-5} {
		t.Errorf("armorPierce = %v, want [-5]", got)
	}
}

func TestPanel_ExploLevel(t *testing.T) {
	st := ParseStatUpdate(statUpdateMsg(1, NewMessageElemInt(171), NewMessageElemShort(51)))
	if got := st.Panel(nil).ExploLevel; got != 51 {
		t.Errorf("exploLevel = %v, want 51", got)
	}
}
