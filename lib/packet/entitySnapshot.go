package packet

import "strings"

// EntitySnapshot is an entity's inventory snapshot extracted from 0x5209.
type EntitySnapshot struct {
	Id     uint64
	RaceId uint32
	Name   string
	Master string
	Region uint32 // where the entity stands; 0 when the shape doesn't match
	Items  []InventoryItem
}

// petPropsMarker is a key that always appears in a pet's props KV string;
// Master.Name is the String element right before it. The player's own
// character lacks this string, so master stays empty.
const petPropsMarker = "PET_AI:"

// ParseEntitySnapshot walks the 0x5209 element list, extracting entity
// name, master name and item list.
//   - Name: first String element (creature.Name).
//   - Master: the String element before the pet-props string (petPropsMarker).
//   - Items: a run of Long -> Byte(2 Private) -> Bin(>=80) is one item entry;
//     parseItemInfo is applied to its Bin. Followed by Bin(80) -> Bin(144) ->
//     String (OptionInfo with ENPFIX/ENSFIX enchants), parsed when present.
func ParseEntitySnapshot(msg Message) (*EntitySnapshot, error) {
	snap := &EntitySnapshot{Items: []InventoryItem{}}

	// Head mirrors the entity-appear packet: byte, id, byte, name, "", "",
	// raceId. Both stay zero when the shape doesn't match, so callers that
	// filter on them fall back to "unknown" rather than to a wrong value.
	if len(msg) > 6 &&
		msg[1].Type() == MessageElemTypeLong &&
		msg[6].Type() == MessageElemTypeInt {

		snap.Id, _ = msg[1].Data().(uint64)
		snap.RaceId, _ = msg[6].Data().(uint32)
	}
	// Position after the look fields: region, x, y.
	if len(msg) > 18 &&
		msg[16].Type() == MessageElemTypeInt &&
		msg[17].Type() == MessageElemTypeInt &&
		msg[18].Type() == MessageElemTypeInt {

		snap.Region, _ = msg[16].Data().(uint32)
	}

	for _, e := range msg {
		if e.Type() == MessageElemTypeString {
			snap.Name, _ = e.Data().(string)
			break
		}
	}

	prevStr := ""
	for _, e := range msg {
		if e.Type() != MessageElemTypeString {
			continue
		}
		s, _ := e.Data().(string)
		if strings.Contains(s, petPropsMarker) {
			snap.Master = prevStr
			break
		}
		prevStr = s
	}

	snap.Items = scanItems(msg)

	// Bag backfill: a bag item's Bin144 u32@12 = its content pocket
	// (verified: festival-outfit bag->102, starlight bag->138). The IBOR
	// key identifies "this is a bag", avoiding false matches from other
	// items' leftover @12 values.
	bagByPocket := map[uint32]uint32{}
	for _, it := range snap.Items {
		if _, isBag := metaIntValue(it.Metadata, "IBOR"); isBag && it.BagPocket != 0 {
			bagByPocket[it.BagPocket] = it.ItemID
		}
	}
	for i := range snap.Items {
		if id, ok := bagByPocket[snap.Items[i].Pocket]; ok {
			snap.Items[i].BagItemID = id
		}
	}

	return snap, nil
}

// ParseItemRecordAt is parseItemAt for callers outside the package: one
// ItemRecord anchored at msg[i] (0x5BD4 bodies start with one).
func ParseItemRecordAt(msg Message, i int) (InventoryItem, int, bool) {
	if i+2 >= len(msg) {
		return InventoryItem{}, i, false
	}
	return parseItemAt(msg, i)
}

// parseItemAt parses one item at i when the Long -> Byte(2) -> Bin(>=80)
// anchor matches there; returns the item, the index after the last element
// consumed, and whether it matched. Shared by 0x5209/0x96CA/0x7212 walkers.
func parseItemAt(msg Message, i int) (InventoryItem, int, bool) {
	if msg[i].Type() != MessageElemTypeLong {
		return InventoryItem{}, i, false
	}
	if msg[i+1].Type() != MessageElemTypeByte {
		return InventoryItem{}, i, false
	}
	if b, ok := msg[i+1].Data().(uint8); !ok || b != 2 {
		return InventoryItem{}, i, false
	}
	if msg[i+2].Type() != MessageElemTypeBin {
		return InventoryItem{}, i, false
	}
	info, ok := msg[i+2].Data().([]byte)
	if !ok || len(info) < 52 {
		return InventoryItem{}, i, false
	}
	it, err := parseItemInfo(info)
	if err != nil {
		return InventoryItem{}, i, false
	}
	it.EID, _ = msg[i].Data().(uint64)
	end := i + 2
	// Variant A (fashion clothes): an extra String sits between Bin80 and
	// Bin144. Skip it so the ext Bin lines up at j.
	j := i + 3
	if j+1 < len(msg) && msg[j].Type() == MessageElemTypeString && msg[j+1].Type() == MessageElemTypeBin {
		j++
	}
	// Enchants come from two sources: ext Bin(144)@j holds enchants
	// already applied to the equipment; OptionInfo string@j+1 holds
	// scroll-granted enchants (ENPFIX/ENSFIX). Merge per slot, string
	// wins. Type/bounds mismatch means no enchant.
	if j < len(msg) && msg[j].Type() == MessageElemTypeBin {
		if ext, ok := msg[j].Data().([]byte); ok {
			it.EnchantPrefix, it.EnchantSuffix = parseExtEnchants(ext)
			parseExtStats(ext, &it)
		}
		end = j
		if j+1 < len(msg) && msg[j+1].Type() == MessageElemTypeString {
			if s, ok := msg[j+1].Data().(string); ok {
				it.Metadata = s
				p, sfx := parseOptionInfo(s)
				if p != 0 {
					it.EnchantPrefix = p
				}
				if sfx != 0 {
					it.EnchantSuffix = sfx
				}
			}
			end = j + 1
		}
		// After the two strings: Byte(count) + count x Bin(40) (Aura
		// upgradeEffect); parseEffectBin and the parsers beside it list the kinds.
		if j+3 < len(msg) && msg[j+2].Type() == MessageElemTypeString && msg[j+3].Type() == MessageElemTypeByte {
			if cnt, ok := msg[j+3].Data().(uint8); ok {
				end = j + 3
				for k := 0; k < int(cnt) && j+4+k < len(msg); k++ {
					if msg[j+4+k].Type() != MessageElemTypeBin {
						break
					}
					b, ok := msg[j+4+k].Data().([]byte)
					if !ok {
						break
					}
					end = j + 4 + k
					if mw, ok := parseMetalwareBin(b); ok {
						it.Metalware = append(it.Metalware, mw)
						continue
					}
					if aw, ok := parseAwakeningBin(b); ok {
						it.Awakening = append(it.Awakening, aw)
						continue
					}
					if kind, eff, ok := parseEffectBin(b); ok {
						switch kind {
						case 0:
							it.PrefixEffects = append(it.PrefixEffects, eff)
						case 1:
							it.SuffixEffects = append(it.SuffixEffects, eff)
						case 10:
							it.BlessEffects = append(it.BlessEffects, eff)
						case 11:
							it.RelicEffects = append(it.RelicEffects, eff)
						case 6:
							it.ArtisanEffects = append(it.ArtisanEffects, eff)
						case 3:
							it.UpgradeEffects = append(it.UpgradeEffects, eff)
						case 5:
							it.FireEffects = append(it.FireEffects, eff)
						}
					}
				}
			}
		}
	}
	if it.ItemID == ExtraSetItemID {
		it.ExtraSetPocket = it.BagPocket
	}
	// @12 is only a content pocket for bags (IBOR); other items hold junk.
	if _, isBag := metaIntValue(it.Metadata, "IBOR"); !isBag {
		it.BagPocket = 0
	}
	return it, end, true
}

// scanItems walks an element list and extracts every item run
// (Long -> Byte(2) -> Bin(>=80), plus ext/OptionInfo/40-byte tails).
// Shared by the 0x5209 snapshot and the 0x96CA beauty-room list.
func scanItems(msg Message) []InventoryItem {
	items := []InventoryItem{}
	for i := 0; i+2 < len(msg); i++ {
		if it, _, ok := parseItemAt(msg, i); ok {
			items = append(items, it)
		}
	}
	return items
}
