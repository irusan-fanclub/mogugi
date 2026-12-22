package packet

import (
	"bytes"
	"compress/zlib"
	"encoding/binary"
	"encoding/hex"
	"fmt"
	"io"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf16"
)

// MagicCircleItemID is the drawn magic circle (瑪奇魔法陣) item.
const MagicCircleItemID = 5100001

// MagicCircleSets is the client's saved sets: 4 sets of 3 item EIDs, 0 = empty.
type MagicCircleSets [4][3]uint64

// The client refuses to save settings of 64 K characters or more.
const maxClientOptionBytes = 1 << 20

var (
	mcSetListRe = regexp.MustCompile(`<mcsetlist\b([^>]*)>`)
	mcSetRe     = regexp.MustCompile(`\bid([0-3])="([^"]*)"`)
)

// ParseMagicCircleSets reads the owner and the mcsetlist of 0x5BEB: (Long character
// id, String "<size>;<hex zlib>" of a UTF-16LE XML). A missing node is an error: unread, not empty.
func ParseMagicCircleSets(msg Message) (uint64, MagicCircleSets, error) {
	var sets MagicCircleSets
	if len(msg) < 2 || msg[0].Type() != MessageElemTypeLong || msg[1].Type() != MessageElemTypeString {
		return 0, sets, fmt.Errorf("0x5BEB: unexpected body of %d elements", len(msg))
	}
	id := msg[0].Data().(uint64)
	_, body, ok := strings.Cut(msg[1].Data().(string), ";")
	if !ok {
		return 0, sets, fmt.Errorf("0x5BEB: no size prefix")
	}
	packed, err := hex.DecodeString(body)
	if err != nil {
		return 0, sets, fmt.Errorf("0x5BEB: %w", err)
	}
	z, err := zlib.NewReader(bytes.NewReader(packed))
	if err != nil {
		return 0, sets, fmt.Errorf("0x5BEB: %w", err)
	}
	defer z.Close()
	raw, err := io.ReadAll(io.LimitReader(z, maxClientOptionBytes))
	if err != nil {
		return 0, sets, fmt.Errorf("0x5BEB: %w", err)
	}
	units := make([]uint16, len(raw)/2)
	for i := range units {
		units[i] = binary.LittleEndian.Uint16(raw[2*i:])
	}
	node := mcSetListRe.FindStringSubmatch(string(utf16.Decode(units)))
	if node == nil {
		return 0, sets, fmt.Errorf("0x5BEB: no mcsetlist")
	}
	for _, m := range mcSetRe.FindAllStringSubmatch(node[1], -1) {
		cells := strings.Split(m[2], "|")
		if len(cells) != 3 {
			return 0, MagicCircleSets{}, fmt.Errorf("0x5BEB: set %s has %d cells", m[1], len(cells))
		}
		for i, cell := range cells {
			eid, err := strconv.ParseUint(cell, 16, 64)
			if err != nil {
				return 0, MagicCircleSets{}, fmt.Errorf("0x5BEB: set %s: bad cell %d", m[1], i)
			}
			sets[m[1][0]-'0'][i] = eid
		}
	}
	return id, sets, nil
}

// MagicCircleAbility returns a magic circle's MCAID and MCELV; false for other items.
func MagicCircleAbility(it InventoryItem) (ability, level int, ok bool) {
	if it.ItemID != MagicCircleItemID {
		return 0, 0, false
	}
	a, hasAbility := metaIntValue(it.Metadata, "MCAID")
	l, hasLevel := metaIntValue(it.Metadata, "MCELV")
	if !hasAbility || !hasLevel {
		return 0, 0, false
	}
	return int(a), int(l), true
}
