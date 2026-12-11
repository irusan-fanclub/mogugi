package app

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/irusan-fanclub/mogugi/lib/event"
	"github.com/irusan-fanclub/mogugi/lib/packet"
)

// dungeonInfoPacket builds a 0x9470 shaped like the v174 capture.
func dungeonInfoPacket(charId uint64, name string, regions ...uint32) *packet.GamePacket {
	msg := packet.Message{
		packet.NewMessageElemLong(charId), packet.NewMessageElemLong(72057594037927943),
		packet.NewMessageElemByte(1), packet.NewMessageElemString(name),
		packet.NewMessageElemInt(3071714933), packet.NewMessageElemInt(31341303),
		packet.NewMessageElemInt(0), packet.NewMessageElemInt(uint32(len(regions))),
	}
	for _, r := range regions {
		msg = append(msg, packet.NewMessageElemInt(r))
	}
	msg = append(msg, packet.NewMessageElemString("<option />"))
	return &packet.GamePacket{At: time.Now(), Op: packet.OpcodeDungeonInfo, Id: 3458764513820540928, Msg: msg}
}

const ownChar = ownCharacterIdBase + 5

// openedFiles lists the run files created so far.
func openedFiles(t *testing.T, dir string) []string {
	t.Helper()
	ents, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	var out []string
	for _, e := range ents {
		out = append(out, e.Name())
	}
	return out
}

func withDungeonDir(t *testing.T) string {
	t.Helper()
	orig := dungeonLogDirPath
	dungeonLogDirPath = t.TempDir()
	t.Cleanup(func() { dungeonLogDirPath = orig })
	return dungeonLogDirPath
}

func TestClassicHighRunIsRecorded(t *testing.T) {
	dir := withDungeonDir(t)
	p := &eventPublisher{entityCache: make(entityCache)}
	p.handlePacket(dungeonInfoPacket(ownChar, "emain_runda_high_hardmode_dungeon_renewal2021", 10000, 10001))
	p.handleSetLocation(setLocationPacket(ownChar, 10000))
	if !p.dgnLog.IsOpen() {
		t.Fatal("困難模式倫達高級 run not recorded")
	}
	if f := getOpenDungeonFile(); !strings.HasPrefix(f, "dungeon_runda_high_hard_") {
		t.Fatalf("open file = %q, want dungeon_runda_high_hard_", f)
	}
	p.handleSetLocation(setLocationPacket(ownChar, 10001))
	if !p.dgnLog.IsOpen() {
		t.Fatal("moving to the boss floor closed the run")
	}
	p.handleSetLocation(setLocationPacket(ownChar, 13))
	if p.dgnLog.IsOpen() {
		t.Fatal("run still open in the lobby")
	}
	if files := openedFiles(t, dir); len(files) != 1 {
		t.Fatalf("files = %v, want the run kept even without chests", files)
	}
	// The instance is gone: its recycled region ids must not reopen a run.
	p.handleSetLocation(setLocationPacket(ownChar, 10000))
	if p.dgnLog.IsOpen() {
		t.Fatal("recycled region reopened a finished run")
	}
}

func TestAlbyHardModeHasItsOwnCode(t *testing.T) {
	withDungeonDir(t)
	p := &eventPublisher{entityCache: make(entityCache)}
	p.handlePacket(dungeonInfoPacket(ownChar, "tircho_alby_high_hardmode_dungeon_renewal2021", 10002, 10003))
	p.handleSetLocation(setLocationPacket(ownChar, 10002))
	if f := getOpenDungeonFile(); !strings.HasPrefix(f, "dungeon_alby_high_hard_") {
		t.Fatalf("open file = %q, want dungeon_alby_high_hard_", f)
	}
	p.dgnLog.Close()
}

func TestNonHardHighRunIsNotRecorded(t *testing.T) {
	withDungeonDir(t)
	p := &eventPublisher{entityCache: make(entityCache)}
	p.handlePacket(dungeonInfoPacket(ownChar, "emain_runda_high_dungeon_renewal2021", 10007, 10008))
	p.handleSetLocation(setLocationPacket(ownChar, 10007))
	if p.dgnLog.IsOpen() {
		t.Fatal("倫達高級 (not 困難模式) opened a run")
	}
}

func TestOtherClassicDungeonIsNotRecorded(t *testing.T) {
	withDungeonDir(t)
	p := &eventPublisher{entityCache: make(entityCache)}
	p.handlePacket(dungeonInfoPacket(ownChar, "emain_runda_high_hardmode_dungeon_renewal2021", 10000, 10001))
	p.handlePacket(dungeonInfoPacket(ownChar, "emain_runda_veteran_dungeon", 10000, 10001))
	p.handleSetLocation(setLocationPacket(ownChar, 10000))
	if p.dgnLog.IsOpen() {
		t.Fatal("an unrecorded dungeon reused the earlier recorded instance")
	}
}

func TestDungeonInfoForAnotherEntityIsIgnored(t *testing.T) {
	withDungeonDir(t)
	p := &eventPublisher{entityCache: make(entityCache)}
	p.handlePacket(dungeonInfoPacket(4504699144764668, "emain_runda_high_hardmode_dungeon_renewal2021", 10000, 10001))
	p.handleSetLocation(setLocationPacket(ownChar, 10000))
	if p.dgnLog.IsOpen() {
		t.Fatal("0x9470 for another entity opened a run")
	}
}

func TestRewardsOnlyMissionsAreRecorded(t *testing.T) {
	for _, c := range []struct {
		mission uint32
		code    string
	}{{715500, "crombas"}, {716000, "glenn_bearna"}, {750003, "rabbie"}} {
		withDungeonDir(t)
		p := &eventPublisher{entityCache: make(entityCache)}
		p.handleQuestInfo(questInfoPacket(7, c.mission, "x"))
		p.handleSetLocation(setLocationPacket(1, 35005))
		if f := getOpenDungeonFile(); !strings.HasPrefix(f, "dungeon_"+c.code+"_") {
			t.Fatalf("mission %d: open file = %q, want dungeon_%s_", c.mission, f, c.code)
		}
		p.handleSetLocation(setLocationPacket(1, 4016))
	}
}

func TestRewardsOnlySummaryKeepsRunRewards(t *testing.T) {
	acc := newRunAccum("crombas", "NTD_dungeon")
	acc.observe(mkAppear("100", 10001, "p", "", 1))
	acc.observe(mkAppear("900", 193810, "佩洛姆", "", 1))
	acc.observe(mkDamage("100", "900", 1, 10, 50))
	acc.observe(mkChest("100", 120, 11))
	acc.observe(mkChest("200", 121, 22))
	acc.observe(mkParty(130, false, "a", ""))
	acc.observe(mkParty(131, true, "a", "b"))
	sum := acc.buildSummary()
	if sum == nil {
		t.Fatal("no summary for a run with rewards")
	}
	if len(sum.Fights) != 0 {
		t.Fatalf("rewards-only run built fights: %+v", sum.Fights)
	}
	r := sum.Rewards
	if r == nil || len(r.Chests) != 2 || r.PartyChest == nil || winnerCount(&event.EventPartyChest{Items: r.PartyChest.Items}) != 2 {
		t.Fatalf("rewards = %+v", r)
	}
}

func TestRewardsOnlySummaryWithoutRewardsIsEmpty(t *testing.T) {
	acc := newRunAccum("glenn_bearna", "x")
	if sum := acc.buildSummary(); sum != nil {
		t.Fatalf("summary = %+v, want nil", sum)
	}
}

func TestBattleIndexCarriesRunRewards(t *testing.T) {
	dir := t.TempDir()
	meta, _ := json.Marshal(dungeonLogMeta{Kind: "meta", Code: "crombas", Tier: "NTD_dungeon", Player: "p",
		MissionId: 715500, StartedAtLocal: "2026-12-11T10:23:20+08:00"})
	sum, _ := json.Marshal(dungeonLogSummary{Kind: "summary", SummaryVersion: summaryVersion,
		Rewards: &fightRewards{Chests: []chestReward{{Owner: "100", Items: []event.ChestItem{{ItemClass: 11, Count: 1}}}}}})
	body := string(meta) + "\n" + string(sum) + "\n"
	if err := os.WriteFile(filepath.Join(dir, "dungeon_crombas_p_20261211_102320.ndjson"), []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
	recs, err := scanBattleRecords(dir)
	if err != nil || len(recs) != 1 {
		t.Fatalf("recs = %+v, err = %v", recs, err)
	}
	if recs[0].Rewards == nil || len(recs[0].Rewards.Chests) != 1 || len(recs[0].Fights) != 0 {
		t.Fatalf("record = %+v", recs[0])
	}
}

func TestClassicDungeonCodes(t *testing.T) {
	for name, want := range map[string]string{
		"tircho_alby_high_hardmode_dungeon_renewal2021": "alby_high_hard",
		"tircho_ciar_high_hardmode_dungeon_renewal2021": "ciar_high_hard",
		"emain_runda_high_hardmode_dungeon_renewal2021": "runda_high_hard",
		"emain_runda_high_dungeon_renewal2021":          "",
		"tircho_alby_shininggem_dungeon":                "",
		"tircho_ciar_dungeon_renewal2021":               "",
		"emain_runda_veteran_dungeon":                   "",
		"dunbarton_rabbie_high_hardmode_dungeon":        "",
	} {
		if got := classicDungeonCode(name); got != want {
			t.Errorf("classicDungeonCode(%q) = %q, want %q", name, got, want)
		}
		if want != "" && !rewardsOnlyCodes[want] {
			t.Errorf("%s is not rewards-only", want)
		}
	}
}
