package packet

import "math"

// Character stats travel in two shapes, both using the same stat ids:
//
//	0x7530 / 0x7532  delta — (byte type, int count) then count × (int id, value)
//	0x5209           full snapshot — positional from element 32 (stat 28) in the
//	                 order of statSnapshotIds; the only packet carrying the
//	                 *base* values (a delta never resends an unchanged stat).
//
// Ids are Aura's Stat enum shifted by +2 in the 26..99 range; 109 and up hold
// the equipped weapon's numbers. Verified against the character panel of
// 地域磨菇 (capture 1785411156) and against Race.xml for eight pet races
// (capture 1785312528). See MabiNotes Packets/op_0x7530_StatUpdatePrivate.md.
// StatType is CType (race and sex, e.g. 8002 = giant male). It sits outside the
// positional block, so the snapshot parser stores it from element 6.
const StatType uint16 = 3

const (
	StatCombatPower    uint16 = 24
	StatLife           uint16 = 28
	StatLifeMaxBase    uint16 = 30
	StatLifeMaxMod     uint16 = 31
	StatMana           uint16 = 32
	StatManaMaxBase    uint16 = 33
	StatManaMaxMod     uint16 = 34
	StatStamina        uint16 = 35
	StatStaminaMaxBse  uint16 = 36
	StatStaminaMaxMod  uint16 = 37
	StatLevel          uint16 = 40
	StatCumulatedLevel uint16 = 41 // rebirth total; the window shows this + level
	StatMaxLevel       uint16 = 42 // highest level ever reached
	StatRebirths       uint16 = 43
	StatAge            uint16 = 46
	StatStr            uint16 = 47
	StatStrMod         uint16 = 48
	StatDex            uint16 = 49
	StatDexMod         uint16 = 50
	StatInt            uint16 = 51
	StatIntMod         uint16 = 52
	StatWill           uint16 = 53
	StatWillMod        uint16 = 54
	StatLuck           uint16 = 55
	StatLuckMod        uint16 = 56
	StatAbilityPoints  uint16 = 65
	StatExploLevel     uint16 = 171 // CExploLevel

	// Dual-wield block: populated only while two weapons are equipped, and
	// zeroed the moment a single weapon is.
	StatLeftAttackMin  uint16 = 74
	StatLeftAttackMax  uint16 = 75
	StatRightAttackMin uint16 = 76
	StatRightAttackMax uint16 = 77

	StatMagicDefenseMod    uint16 = 86
	StatMagicProtectionMod uint16 = 87
	StatMagicAttackMod     uint16 = 88
	StatProtectionMod      uint16 = 94
	StatDefenseMod         uint16 = 96

	// Single-weapon block, anchored on pets whose Race.xml lists these.
	StatAttackMin uint16 = 109
	StatAttackMax uint16 = 110
	StatInjuryMin uint16 = 111
	StatInjuryMax uint16 = 112
	StatCritical  uint16 = 115
	StatBalance   uint16 = 118

	// 信念值 gauge (CTuairim) and its cap, in the owner's snapshot and 0x7530.
	StatTuairim    uint16 = 198
	StatTuairimMax uint16 = 199
)

// statSnapshotFirst is the 0x5209 element index holding the first stat of the
// block; CType and combat power sit before it, at elements of their own.
const (
	statSnapshotFirst  = 32
	snapshotTypeElem   = 6
	snapshotCombatElem = 25
)

// statSnapshotIds is the id order of the positional block; ids between the
// ranges are not sent, and what follows 214 (a Short first) is not a stat.
var statSnapshotIds = [...]struct{ first, last uint16 }{
	{28, 148}, {162, 162}, {164, 169}, {171, 184}, {191, 214},
}

// statFromSnapshot is a reserved key, no real stat id: ParseStatSnapshot sets
// it so a merged table remembers that it has been through a snapshot.
const statFromSnapshot uint16 = math.MaxUint16

// StatTable maps a stat id to its value.
type StatTable map[uint16]float64

func statValue(e IMessageElem) (float64, bool) {
	switch v := e.Data().(type) {
	case uint8:
		return float64(v), true
	case uint16:
		return float64(v), true
	case uint32:
		return float64(v), true
	case uint64:
		return float64(v), true
	case float32:
		return float64(v), true
	}
	return 0, false
}

// ParseStatUpdate reads the (id, value) pairs of a 0x7530 / 0x7532 delta.
func ParseStatUpdate(msg Message) StatTable {
	const head = 2
	if len(msg) < head || msg[1].Type() != MessageElemTypeInt {
		return nil
	}
	count := int(msg[1].Data().(uint32))

	st := make(StatTable, min(count, (len(msg)-head)/2))
	for i := range count {
		k := head + i*2
		if k+1 >= len(msg) || msg[k].Type() != MessageElemTypeInt {
			break
		}
		if v, ok := statValue(msg[k+1]); ok {
			st[uint16(msg[k].Data().(uint32))] = v
		}
	}
	return st
}

// ParseStatSnapshot reads the positional stat block of a 0x5209 owner
// snapshot. Non-numeric stats (169 is the last town, a string) are skipped
// without shifting the ids that follow.
func ParseStatSnapshot(msg Message) StatTable {
	if len(msg) <= statSnapshotFirst {
		return nil
	}
	st := make(StatTable, 256)
	st[statFromSnapshot] = 1
	if msg[snapshotTypeElem].Type() == MessageElemTypeInt {
		st[StatType] = float64(msg[snapshotTypeElem].Data().(uint32))
	}
	if v, ok := statValue(msg[snapshotCombatElem]); ok {
		st[StatCombatPower] = v
	}
	i := statSnapshotFirst
	for _, r := range statSnapshotIds {
		for id := r.first; id <= r.last && i < len(msg); id, i = id+1, i+1 {
			if v, ok := statValue(msg[i]); ok {
				st[id] = v
			}
		}
	}
	return st
}

// Merge overlays a delta onto the table.
func (t StatTable) Merge(delta StatTable) {
	for k, v := range delta {
		t[k] = v
	}
}

// Panel is the subset of the character window that the wire actually
// determines. The five stats' totals, the defence/protection base and the
// 傷害 range are NOT here: the client derives those from level, skills and
// arcana, and the packets carry only the parts below.
type Panel struct {
	CombatPower float64 `json:"combatPower"`
	Life        float64 `json:"life"`
	LifeMax     float64 `json:"lifeMax"`
	LifeMaxMod  float64 `json:"lifeMaxMod"`
	Mana        float64 `json:"mana"`
	ManaMax     float64 `json:"manaMax"`
	ManaMaxMod  float64 `json:"manaMaxMod"`

	Stamina       float64 `json:"stamina"`
	StaminaMax    float64 `json:"staminaMax"`
	StaminaMaxMod float64 `json:"staminaMaxMod"`
	Level         float64 `json:"level"`
	ExploLevel    float64 `json:"exploLevel"`
	// CumulatedLevel is the rebirth total without the current level; CharType is CType.
	CumulatedLevel float64 `json:"cumulatedLevel"`
	CharType       float64 `json:"charType"`
	AbilityPoints  float64 `json:"abilityPoints"`

	// Base values — what the character window shows in parentheses.
	Str  float64 `json:"str"`
	Dex  float64 `json:"dex"`
	Int  float64 `json:"int"`
	Will float64 `json:"will"`
	Luck float64 `json:"luck"`
	// Equipment/buff part of the same stats. The window's total is larger
	// still (arcana and talents are added client-side).
	StrMod  float64 `json:"strMod"`
	DexMod  float64 `json:"dexMod"`
	IntMod  float64 `json:"intMod"`
	WillMod float64 `json:"willMod"`
	LuckMod float64 `json:"luckMod"`

	// Weapon numbers. With two weapons equipped the 109 block is empty and
	// each hand reports separately; AttackMin/Max is then the right hand.
	DualWield    bool    `json:"dualWield"`
	AttackMin    float64 `json:"attackMin"`
	AttackMax    float64 `json:"attackMax"`
	OffAttackMin float64 `json:"offAttackMin"`
	OffAttackMax float64 `json:"offAttackMax"`
	InjuryMin    float64 `json:"injuryMin"`
	InjuryMax    float64 `json:"injuryMax"`
	Critical     float64 `json:"critical"`
	Balance      float64 `json:"balance"`

	MagicAttackMod     float64 `json:"magicAttackMod"`
	DefenseMod         float64 `json:"defenseMod"`
	ProtectionMod      float64 `json:"protectionMod"`
	MagicDefenseMod    float64 `json:"magicDefenseMod"`
	MagicProtectionMod float64 `json:"magicProtectionMod"`

	// Parts is nil until a snapshot, Limits until a 0xAF5A.
	Parts  *PanelParts `json:"parts"`
	Limits *StatLimits `json:"limits"`
}

// PanelParts is the raw stat components, signed, for totals built from base values.
type PanelParts struct {
	AttackMin [4]float64 `json:"attackMin"` // 66, 67, 109, 119
	AttackMax [4]float64 `json:"attackMax"` // 68, 69, 110, 120
	Balance   [3]float64 `json:"balance"`   // 97, 98, 118

	// Item values land in the BaseMod half (113, 114, 116, 117).
	Defense         [3]float64 `json:"defense"`         // 95, 96, 117
	Protection      [3]float64 `json:"protection"`      // 93, 94, 116
	MagicDefense    [2]float64 `json:"magicDefense"`    // 86, 113
	MagicProtection [2]float64 `json:"magicProtection"` // 87, 114
	ArmorPierce     [1]float64 `json:"armorPierce"`     // 99
	CritRate        [3]float64 `json:"critRate"`        // 91, 92, 115; Floats

	// Each is *Base, *Mod, *ByFood, Ctoxic*, CEweca*, Ccondition*.
	Str  [6]float64 `json:"str"`
	Int  [6]float64 `json:"int"`
	Dex  [6]float64 `json:"dex"`
	Will [6]float64 `json:"will"`
	Luck [6]float64 `json:"luck"`

	Base         BaseParts         `json:"base"`
	WeaponAttack WeaponAttackParts `json:"weaponAttack"`
}

// BaseParts holds the base values of the stats without their own array.
type BaseParts struct {
	Life       float64 `json:"life"`
	Mana       float64 `json:"mana"`
	Stamina    float64 `json:"stamina"`
	Defense    float64 `json:"defense"`
	Protection float64 `json:"protection"`
}

// WeaponAttackParts is the [min, max] bonus of each weapon type.
type WeaponAttackParts struct {
	Melee         [2]float64 `json:"melee"`
	Range         [2]float64 `json:"range"`
	DualGun       [2]float64 `json:"dualGun"` // 127/128 not yet checked against the window
	Shuriken      [2]float64 `json:"shuriken"`
	CombatTalent  [2]float64 `json:"combatTalent"`
	ArcheryTalent [2]float64 `json:"archeryTalent"`
	ChainBlade    [2]float64 `json:"chainBlade"`
	Knuckle       [2]float64 `json:"knuckle"`
}

// StatLimits is how much the arcana total level raises each cap (0xAF5A).
type StatLimits struct {
	Life     float64 `json:"life"`
	Mana     float64 `json:"mana"`
	Stamina  float64 `json:"stamina"`
	Str      float64 `json:"str"`
	Int      float64 `json:"int"`
	Dex      float64 `json:"dex"`
	Will     float64 `json:"will"`
	Luck     float64 `json:"luck"`
	Critical float64 `json:"critical"`
	Balance  float64 `json:"balance"`
}

// ParseStatLimits reads a 0xAF5A body: Int 10, then ten Shorts.
func ParseStatLimits(msg Message) (StatLimits, bool) {
	const count = 10
	if len(msg) <= count || msg[0].Type() != MessageElemTypeInt || msg[0].Data().(uint32) != count {
		return StatLimits{}, false
	}
	var v [count]float64
	for i := range v {
		if msg[i+1].Type() != MessageElemTypeShort {
			return StatLimits{}, false
		}
		v[i] = float64(msg[i+1].Data().(uint16))
	}
	return StatLimits{
		Life: v[0], Mana: v[1], Stamina: v[2],
		Str: v[3], Int: v[4], Dex: v[5], Will: v[6], Luck: v[7],
		Critical: v[8], Balance: v[9],
	}, true
}

// signed reads a Short stat, which travels unsigned: 65531 is -5.
func (t StatTable) signed(id uint16) float64 {
	if v := t[id]; v > math.MaxInt16 {
		return v - (math.MaxUint16 + 1)
	}
	return t[id]
}

// parts collects the components by stat id (iruneko character-parameter.md).
func (t StatTable) parts() *PanelParts {
	six := func(base, mod, food, toxic, eweca, condition uint16) [6]float64 {
		return [6]float64{t[base], t[mod], t[food], t[toxic], t[eweca], t[condition]}
	}
	pair := func(min, max uint16) [2]float64 { return [2]float64{t.signed(min), t.signed(max)} }
	return &PanelParts{
		AttackMin: [4]float64{t.signed(66), t.signed(67), t.signed(109), t.signed(119)},
		AttackMax: [4]float64{t.signed(68), t.signed(69), t.signed(110), t.signed(120)},
		Balance:   [3]float64{t.signed(97), t.signed(98), t.signed(118)},

		Defense:         [3]float64{t.signed(95), t.signed(96), t.signed(117)},
		Protection:      [3]float64{t[93], t[94], t[116]},
		MagicDefense:    [2]float64{t[86], t[113]},
		MagicProtection: [2]float64{t[87], t[114]},
		ArmorPierce:     [1]float64{t.signed(99)},
		CritRate:        [3]float64{t[91], t[92], t[StatCritical]},
		Str:             six(StatStr, StatStrMod, 60, 164, 191, 176),
		Int:             six(StatInt, StatIntMod, 62, 165, 192, 177),
		Dex:             six(StatDex, StatDexMod, 61, 166, 193, 178),
		Will:            six(StatWill, StatWillMod, 63, 167, 194, 179),
		Luck:            six(StatLuck, StatLuckMod, 64, 168, 195, 180),
		Base: BaseParts{
			Life: t[StatLifeMaxBase], Mana: t[StatManaMaxBase], Stamina: t[StatStaminaMaxBse],
			Defense: t.signed(95), Protection: t[93],
		},
		WeaponAttack: WeaponAttackParts{
			Melee: pair(119, 120), Range: pair(123, 124),
			DualGun: pair(127, 128), Shuriken: pair(131, 132),
			CombatTalent: pair(135, 136), ArcheryTalent: pair(137, 138),
			ChainBlade: pair(200, 201), Knuckle: pair(204, 205),
		},
	}
}

// Panel derives the character-window values from the stat table; limits may be nil.
func (t StatTable) Panel(limits *StatLimits) Panel {
	p := Panel{
		CombatPower:    t[StatCombatPower],
		Life:           t[StatLife],
		LifeMax:        t[StatLifeMaxBase] + t[StatLifeMaxMod],
		LifeMaxMod:     t[StatLifeMaxMod],
		Mana:           t[StatMana],
		ManaMax:        t[StatManaMaxBase] + t[StatManaMaxMod],
		ManaMaxMod:     t[StatManaMaxMod],
		Stamina:        t[StatStamina],
		StaminaMax:     t[StatStaminaMaxBse] + t[StatStaminaMaxMod],
		StaminaMaxMod:  t[StatStaminaMaxMod],
		Level:          t[StatLevel],
		ExploLevel:     t[StatExploLevel],
		CumulatedLevel: t[StatCumulatedLevel],
		CharType:       t[StatType],
		AbilityPoints:  t[StatAbilityPoints],

		Str: t[StatStr], Dex: t[StatDex], Int: t[StatInt], Will: t[StatWill], Luck: t[StatLuck],
		StrMod: t[StatStrMod], DexMod: t[StatDexMod], IntMod: t[StatIntMod],
		WillMod: t[StatWillMod], LuckMod: t[StatLuckMod],

		InjuryMin: t[StatInjuryMin], InjuryMax: t[StatInjuryMax],
		Critical: t[StatCritical], Balance: t[StatBalance],

		MagicAttackMod:     t[StatMagicAttackMod],
		DefenseMod:         t.signed(StatDefenseMod),
		ProtectionMod:      t[StatProtectionMod],
		MagicDefenseMod:    t[StatMagicDefenseMod],
		MagicProtectionMod: t[StatMagicProtectionMod],

		Limits: limits,
	}
	// Without a snapshot the unsent stats would read as 0.
	if _, ok := t[statFromSnapshot]; ok {
		p.Parts = t.parts()
	}

	p.DualWield = t[StatLeftAttackMax] > 0 || t[StatRightAttackMax] > 0
	if p.DualWield {
		p.AttackMin, p.AttackMax = t[StatRightAttackMin], t[StatRightAttackMax]
		p.OffAttackMin, p.OffAttackMax = t[StatLeftAttackMin], t[StatLeftAttackMax]
	} else {
		p.AttackMin, p.AttackMax = t[StatAttackMin], t[StatAttackMax]
	}
	return p
}
