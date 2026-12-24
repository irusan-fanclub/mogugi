package packet

import "fmt"

// Element counts of 0xAA99: a header, one record per facility, a tail.
const (
	farmHeaderLen = 19
	farmItemLen   = 23
	farmTailLen   = 2
)

// PrivateFarm is the facility list sent once on entering a farm.
type PrivateFarm struct {
	OwnerId uint64
	Items   []FarmItem
}

// FarmItem is one placed facility. FacilityId is a PrivateFarm.xml Facility ID;
// Metadata is the raw KV text, which holds the upgrades of special models.
type FarmItem struct {
	FacilityId uint32 `json:"facilityId"`
	Metadata   string `json:"metadata"`
}

// ParsePrivateFarm reads 0xAA99. The element count must fit exactly, so a
// changed layout is an error instead of a wrong list.
func ParsePrivateFarm(msg Message) (PrivateFarm, error) {
	var f PrivateFarm
	if len(msg) < farmHeaderLen+farmTailLen {
		return f, fmt.Errorf("0xAA99: %d elements is too short", len(msg))
	}
	owner, ok := msg[4].Data().(uint64)
	if !ok {
		return f, fmt.Errorf("0xAA99: owner is not a Long")
	}
	f.OwnerId = owner
	count, ok := msg[18].Data().(uint32)
	if !ok {
		return f, fmt.Errorf("0xAA99: facility count is not an Int")
	}
	if want := farmHeaderLen + int64(count)*farmItemLen + farmTailLen; int64(len(msg)) != want {
		return f, fmt.Errorf("0xAA99: %d elements for %d facilities, want %d", len(msg), count, want)
	}
	f.Items = make([]FarmItem, 0, count)
	for i := farmHeaderLen; i < len(msg)-farmTailLen; i += farmItemLen {
		id, okId := msg[i+2].Data().(uint32)
		meta, okMeta := msg[i+19].Data().(string)
		if !okId || !okMeta {
			return PrivateFarm{OwnerId: owner}, fmt.Errorf("0xAA99: unexpected facility record at element %d", i)
		}
		f.Items = append(f.Items, FarmItem{FacilityId: id, Metadata: meta})
	}
	return f, nil
}
