package packet

import (
	"fmt"
	"strconv"
	"strings"
)

// MetalwareEntry is one metalware ability (ability id + level).
type MetalwareEntry struct {
	AbilityID uint32
	Level     uint32
	// SkillEffect identifies an old-style entry (AbilityID 0); nil otherwise.
	*SkillEffect
}

// SkillEffect identifies a FuncCode 27 record: param code, skill id and the
// skill's variable number.
type SkillEffect struct {
	Code  uint32
	Skill uint32
	Var   int32
}

// Awakening is one echo stone awakening line.
type Awakening struct {
	Code  uint32
	Level uint32
	Skill uint32
	Var   int32
}

// EnchantEffect is the rolled actual value of one equipment effect line
// (40-byte record, classified by kind: see parseEffectBin).
// Range effects (e.g. +(50~55)) store the rolled value; may be negative
// (e.g. magic attack -20).
type EnchantEffect struct {
	Code      uint32 // param code (1=LifeMax,3=ManaMax,16=AttMax,19=Crit,20=Prot,22=Balance,53=MagAtt,54=MagProt,178=puppet dmg...)
	Value     int32  // actual value (i16, may be negative)
	CondSkill uint32 // condition skill id (0=none)
	CondRank  uint32 // condition skill rank (6=A ...)
	// Func is the condition's function (10=none) with parameters A and B, whose
	// meaning depends on it; CondSkill and CondRank only fit 14 (skill rank).
	Func uint8
	A, B uint16
}

// SpecialUpgrade is an item's special upgrade: Type 256=N, 512=S, 1024=R
// (other values are passed on as read).
type SpecialUpgrade struct {
	Type, Level uint32
}

// InventoryItem is one item extracted from the 0x5209 inventory.
type InventoryItem struct {
	// EID is the ItemEID (the Long that anchors the record); 0 when the
	// anchor is missing. Stable across logins per iruneko itemformat.md.
	EID       uint64
	ItemID    uint32
	Qty       uint32
	Container string // main | equip | bag | pet_* | unknown
	Pocket    uint32 // raw pocket id from Item.Info @0
	// BagItemID is the item id of the bag this item sits in (0=not in a
	// user bag). Rule (measured): a bag item (IBOR marker) has its content
	// pocket in OptionInfo(Bin144) u32@12 (festival bag->102, starlight 138).
	// Non-IBOR items can carry unrelated values there.
	BagItemID uint32
	// BagPocket is the content pocket a bag item provides (Bin144 u32@12);
	// 0 unless the item has IBOR. Also pairs contents to bags in snapshots.
	BagPocket uint32
	// ExtraSetPocket is the first pocket of the extra equipment set this
	// switch item stands for (Bin144 u32@12); 0 on any other item.
	ExtraSetPocket uint32
	PosX      uint32
	PosY      uint32
	// EnchantPrefix / EnchantSuffix are the enchant ids from the OptionInfo
	// string (ENPFIX / ENSFIX), 0=none. Name lookup is deferred; id as-is.
	EnchantPrefix uint32
	EnchantSuffix uint32
	// Item stats (from ext Bin(144)): durability x1000, defense, protection,
	// attack min/max.
	Durability    uint32
	DurabilityMax uint32
	Defense       uint32
	Protection    int32
	AttackMin     uint32
	AttackMax     uint32
	InjuryMin     uint32
	InjuryMax     uint32
	Balance       int32
	Critical      int32
	// Colors are the six dye slots A-F (Bin80 @8/12/16/24/28/32, low 24 bits
	// = 0xRRGGBB).
	Colors [6]uint32
	// Metalware is the metalware ability list (kind-7 40-byte records).
	Metalware []MetalwareEntry
	// Awakening is the echo stone awakening list (kind-8 records).
	Awakening []Awakening
	// Effect-line actual values (40-byte records): kind-0 prefix / kind-1
	// suffix / kind-10 bless / kind-11 relic.
	PrefixEffects []EnchantEffect
	SuffixEffects []EnchantEffect
	BlessEffects  []EnchantEffect
	RelicEffects  []EnchantEffect
	// Kind-6 artisan upgrade / kind-3 upgrade / kind-5 holy fire lines.
	ArtisanEffects []EnchantEffect
	UpgradeEffects []EnchantEffect
	FireEffects    []EnchantEffect
	// Special is nil when the item has no special upgrade.
	Special *SpecialUpgrade
	// Metadata is the raw MetaData1 KV string (MDEF/MPROT/OWNER/IMRBV/HOWA...);
	// the frontend interprets known keys, kept for forward compatibility.
	Metadata string
}

// parseExtEnchants reads the enchants already applied to equipment from an
// item's ext Bin (Item.OptionInfo, 144 bytes): prefix u16 @60, suffix u16
// @62 (LE). Zero for non-equipment.
func parseExtEnchants(ext []byte) (prefix, suffix uint32) {
	if len(ext) < 64 {
		return 0, 0
	}
	return uint32(le.Uint16(ext[60:])), uint32(le.Uint16(ext[62:]))
}

// parseExtStats reads item stats from the ext Bin(144): durability u32@16/@20 (x1000),
// attack u16@28/@30, injury u16@32/@34, balance i8@36, critical i8@37, defense u32@40,
// protection i16@44 (@46 is the effective range, not read).
func parseExtStats(ext []byte, it *InventoryItem) {
	if len(ext) < 48 {
		return
	}
	it.BagPocket = le.Uint32(ext[12:])
	it.Durability = le.Uint32(ext[16:])
	it.DurabilityMax = le.Uint32(ext[20:])
	it.AttackMin = uint32(le.Uint16(ext[28:]))
	it.AttackMax = uint32(le.Uint16(ext[30:]))
	it.InjuryMin = uint32(le.Uint16(ext[32:]))
	it.InjuryMax = uint32(le.Uint16(ext[34:]))
	it.Balance = int32(int8(ext[36]))
	it.Critical = int32(int8(ext[37]))
	it.Defense = le.Uint32(ext[40:])
	it.Protection = int32(int16(le.Uint16(ext[44:])))
}

// parseMetalwareBin parses a 40-byte record trailing an item; when kind
// (u32@0) is 7 it is a metalware ability: level u16@14, ability id u32@36
// (FuncCode u16@8 = 27 has no id). Other kinds return false.
func parseMetalwareBin(b []byte) (MetalwareEntry, bool) {
	if len(b) < 40 || le.Uint32(b[0:]) != 7 {
		return MetalwareEntry{}, false
	}
	m := MetalwareEntry{
		AbilityID: le.Uint32(b[36:]),
		Level:     uint32(le.Uint16(b[14:])),
	}
	if le.Uint16(b[8:]) == 27 {
		e := parseSkillEffect(b)
		m.SkillEffect = &e
	}
	return m, true
}

// parseSkillEffect reads code u8@12, skill u16@16 and variable i16@18.
func parseSkillEffect(b []byte) SkillEffect {
	return SkillEffect{
		Code:  uint32(b[12]),
		Skill: uint32(le.Uint16(b[16:])),
		Var:   int32(int16(le.Uint16(b[18:]))),
	}
}

// parseAwakeningBin parses a kind-8 40-byte record (echo stone awakening).
func parseAwakeningBin(b []byte) (Awakening, bool) {
	if len(b) < 40 || le.Uint32(b[0:]) != 8 {
		return Awakening{}, false
	}
	e := parseSkillEffect(b)
	return Awakening{Code: e.Code, Level: uint32(le.Uint16(b[14:])), Skill: e.Skill, Var: e.Var}, true
}

// parseEffectBin parses a 40-byte effect line: param code @12, value i16@14,
// condition function u8@32, its parameters u16@36 and @38. Returns kind for
// caller routing (0=prefix, 1=suffix, 3=upgrade, 5=fire, 6=artisan, 10=bless, 11=relic).
func parseEffectBin(b []byte) (kind uint32, e EnchantEffect, ok bool) {
	if len(b) < 40 {
		return 0, EnchantEffect{}, false
	}
	kind = le.Uint32(b[0:])
	var code uint32
	switch kind {
	case 11:
		// Always escaped, to the same code; the skill is what tells them apart.
		code = uint32(le.Uint16(b[12:]))
	case 0, 1, 3, 5, 6, 10:
		// The code is u8@12; 254 escapes to the u32@20.
		if code = uint32(b[12]); code == 254 {
			code = le.Uint32(b[20:])
		}
	default:
		return kind, EnchantEffect{}, false
	}
	e = EnchantEffect{
		Code:      code,
		Value:     int32(int16(le.Uint16(b[14:]))),
		CondSkill: uint32(le.Uint16(b[36:])),
		CondRank:  uint32(b[39]),
		Func:      b[32],
		A:         le.Uint16(b[36:]),
		B:         le.Uint16(b[38:]),
	}
	// All-zero record (padding / unknown) is not an effect line.
	if e.Code == 0 && e.Value == 0 && e.CondSkill == 0 {
		return kind, EnchantEffect{}, false
	}
	return kind, e, true
}

// metaIntValue reads a key's integer value from a MetaData1 KV string
// ("KEY:type:value;").
func metaIntValue(meta, key string) (int64, bool) {
	for _, tok := range strings.Split(meta, ";") {
		parts := strings.SplitN(tok, ":", 3)
		if len(parts) == 3 && parts[0] == key {
			if v, err := strconv.ParseInt(parts[2], 10, 64); err == nil {
				return v, true
			}
		}
	}
	return 0, false
}

// parseOptionInfo parses a Mabinogi item's OptionInfo string
// ("KEY:type:value;KEY:type:value;...") for the prefix (ENPFIX) and suffix
// (ENSFIX) enchant ids. Missing key returns 0. Scrolls use this; enchants
// already applied to equipment live in the ext Bin (see parseExtEnchants),
// merged by the caller.
// ParseOptionInfo reads the ENPFIX/ENSFIX enchant ids from an option string.
func ParseOptionInfo(s string) (prefix, suffix uint32) { return parseOptionInfo(s) }

func parseOptionInfo(s string) (prefix, suffix uint32) {
	for _, tok := range strings.Split(s, ";") {
		if tok == "" {
			continue
		}
		parts := strings.SplitN(tok, ":", 3)
		if len(parts) != 3 {
			continue
		}
		switch parts[0] {
		case "ENPFIX":
			if v, err := strconv.ParseUint(parts[2], 10, 32); err == nil {
				prefix = uint32(v)
			}
		case "ENSFIX":
			if v, err := strconv.ParseUint(parts[2], 10, 32); err == nil {
				suffix = uint32(v)
			}
		}
	}
	return
}

// ContainerForPocket maps a pocket id to the container class used by
// InventoryItem.Container.
func ContainerForPocket(pocket uint32) string { return containerFromRecType(pocket) }

// containerFromRecType maps the pocket id from Item.Info @0 to a container
// class. It is not a small enum but a pocket/bag id: 2=main, small values=
// worn equipment slots (5=clothes...), large values=individual bags (one id
// each). Pet snapshot ids 20/86/100/101 keep their legacy names.
func containerFromRecType(rec uint32) string {
	switch {
	case rec == 2:
		return "main"
	case rec == 20:
		return "pet_equip"
	case rec == 86:
		return "pet_bag"
	case rec == 100 || rec == 101:
		return "pet_subbag"
	case rec == 23:
		return "quest" // quest tab
	case rec >= 3 && rec <= 22:
		return "equip" // worn equipment slot
	default:
		return "bag" // expansion bag or system tab (pocket id differs per bag)
	}
}

// parseItemInfo parses 80-byte Item.Info: pocket@0, ItemId@4, dye slots A-F @8/12/16/24/28/32
// (low 24 bits = 0xRRGGBB), Qty@36, PosX@44, PosY@48 (uint32 LE), and special upgrade
// level u32@68 and type u16@72 when long enough.
func parseItemInfo(info []byte) (InventoryItem, error) {
	if len(info) < 52 {
		return InventoryItem{}, fmt.Errorf("item info too short: %d", len(info))
	}
	pocket := le.Uint32(info[0:])
	it := InventoryItem{
		ItemID:    le.Uint32(info[4:]),
		Qty:       le.Uint32(info[36:]),
		Container: containerFromRecType(pocket),
		Pocket:    pocket,
		PosX:      le.Uint32(info[44:]),
		PosY:      le.Uint32(info[48:]),
	}
	for i, off := range [6]int{8, 12, 16, 24, 28, 32} {
		it.Colors[i] = le.Uint32(info[off:]) & 0x00ffffff
	}
	if len(info) >= 74 {
		if level := le.Uint32(info[68:]); level != 0 {
			it.Special = &SpecialUpgrade{Type: uint32(le.Uint16(info[72:])), Level: level}
		}
	}
	return it, nil
}
