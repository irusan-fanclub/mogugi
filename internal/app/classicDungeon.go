package app

import (
	"strings"

	"github.com/irusan-fanclub/mogugi/lib/packet"
)

// classicDungeon is the own character's classic-dungeon instance from 0x9470:
// its internal name and the recycled region ids (10000+) it occupies.
type classicDungeon struct {
	code    string // record code, "" when the dungeon is not recorded
	name    string
	regions []uint32
}

// classicDungeonCode maps a 0x9470 dungeon name to its record code. The name
// varies with the pass used (tircho_alby_shininggem_dungeon,
// tircho_alby_high_hardmode_dungeon_renewal2021), so only the prefix counts.
func classicDungeonCode(name string) string {
	if !strings.HasPrefix(name, "tircho_alby") {
		return ""
	}
	if strings.Contains(name, "hardmode") {
		return "alby_hard"
	}
	return "alby"
}

// handleDungeonInfo records the own character's classic-dungeon instance.
// Every own 0x9470 replaces the last, so an unrecorded dungeon clears it.
func (t *eventPublisher) handleDungeonInfo(p *packet.GamePacket) {
	const nameIdx, countIdx = 3, 7
	charId, ok := msgNum(p, 0)
	if !ok || !isOwnCharacterId(charId) {
		return
	}
	name, ok := msgString(p, nameIdx)
	if !ok {
		return
	}
	n, ok := msgNum(p, countIdx)
	if !ok || n > uint64(len(p.Msg)) {
		return
	}
	cd := &classicDungeon{code: classicDungeonCode(name), name: name}
	for i := 0; i < int(n); i++ {
		r, ok := msgNum(p, countIdx+1+i)
		if !ok {
			return
		}
		cd.regions = append(cd.regions, uint32(r))
	}
	t.Lock()
	t.classicRun = cd
	t.Unlock()
}
