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

// classicDungeons: 0x9470 name prefix -> record code. The rest of the name
// depends on the pass (tircho_alby_shininggem_dungeon,
// tircho_alby_high_hardmode_dungeon_renewal2021, emain_runda_veteran_dungeon).
var classicDungeons = []struct{ prefix, code string }{
	{"tircho_alby_", "alby"},  // 艾菲
	{"tircho_ciar_", "ciar"},  // 賽維爾
	{"emain_runda_", "runda"}, // 倫達
}

// classicDungeonCode maps a 0x9470 dungeon name to its record code. Only the
// 高級 (_high_) runs are recorded; 困難模式 (hardmode) adds "_hard".
func classicDungeonCode(name string) string {
	if !strings.Contains(name, "_high_") {
		return ""
	}
	for _, d := range classicDungeons {
		if strings.HasPrefix(name, d.prefix) {
			if strings.Contains(name, "hardmode") {
				return d.code + "_high_hard"
			}
			return d.code + "_high"
		}
	}
	return ""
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
