package app

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/irusan-fanclub/mogugi/lib/packet"
)

func TestSanitizeEntityName(t *testing.T) {
	cases := map[string]string{
		"小雞七號":      "小雞七號",
		"a/b\\c":    "a_b_c",
		"name:1*2?": "name_1_2_",
		"  trim  ":  "trim",
		"":          "_unnamed",
	}
	for in, want := range cases {
		if got := sanitizeEntityName(in); got != want {
			t.Fatalf("sanitizeEntityName(%q)=%q want %q", in, got, want)
		}
	}
}

func TestWriteAndReadItemIndex(t *testing.T) {
	dir := t.TempDir()
	snap := &packet.EntitySnapshot{
		Name:   "小雞七號",
		Master: "嵐嵐小雞",
		Items: []packet.InventoryItem{
			{ItemID: 40026, Qty: 1, Container: "main", PosX: 3, PosY: 0},
			{ItemID: 12345, Qty: 9, Container: "pet_bag", PosX: 0, PosY: 0},
		},
	}
	if err := writeEntityCSVTo(dir, snap); err != nil {
		t.Fatalf("write: %v", err)
	}
	// Overwrite semantics: writing the same entity again replaces, not appends.
	snap.Items = snap.Items[:1]
	if err := writeEntityCSVTo(dir, snap); err != nil {
		t.Fatalf("rewrite: %v", err)
	}

	idx, err := readItemIndexFrom(dir)
	if err != nil {
		t.Fatalf("read: %v", err)
	}
	if len(idx) != 1 || idx[0].Entity != "小雞七號" || idx[0].Master != "嵐嵐小雞" {
		t.Fatalf("unexpected index: %+v", idx)
	}
	if len(idx[0].Items) != 1 || idx[0].Items[0].ID != 40026 {
		t.Fatalf("overwrite failed: %+v", idx[0].Items)
	}
}

func TestWriteAndReadItemIndex_Enchant(t *testing.T) {
	dir := t.TempDir()
	snap := &packet.EntitySnapshot{
		Name: "嫩煎雞小羊01",
		Items: []packet.InventoryItem{
			{ItemID: 62005, Qty: 1, Container: "main", EnchantPrefix: 21203, EnchantSuffix: 11107},
			{ItemID: 16009, Qty: 1, Container: "main"}, // no enchant
		},
	}
	if err := writeEntityCSVTo(dir, snap); err != nil {
		t.Fatalf("write: %v", err)
	}
	idx, err := readItemIndexFrom(dir)
	if err != nil {
		t.Fatalf("read: %v", err)
	}
	if len(idx) != 1 || len(idx[0].Items) != 2 {
		t.Fatalf("unexpected index: %+v", idx)
	}
	if idx[0].Items[0].EnchantPrefix != 21203 || idx[0].Items[0].EnchantSuffix != 11107 {
		t.Errorf("item0 enchant=%d/%d want 21203/11107", idx[0].Items[0].EnchantPrefix, idx[0].Items[0].EnchantSuffix)
	}
	if idx[0].Items[1].EnchantPrefix != 0 || idx[0].Items[1].EnchantSuffix != 0 {
		t.Errorf("item1 enchant=%d/%d want 0/0", idx[0].Items[1].EnchantPrefix, idx[0].Items[1].EnchantSuffix)
	}
}

func TestWriteAndReadItemIndex_MetalwareAndStats(t *testing.T) {
	dir := t.TempDir()
	snap := &packet.EntitySnapshot{
		Name: "嫩煎雞小羊01",
		Items: []packet.InventoryItem{
			{ItemID: 16009, Container: "main", EnchantSuffix: 30105,
				Durability: 8000, DurabilityMax: 8000, Defense: 1, AttackMin: 1, AttackMax: 7,
				Metalware: []packet.MetalwareEntry{{AbilityID: 4300106, Level: 8}, {AbilityID: 3501002, Level: 13}}},
		},
	}
	if err := writeEntityCSVTo(dir, snap); err != nil {
		t.Fatalf("write: %v", err)
	}
	idx, err := readItemIndexFrom(dir)
	if err != nil {
		t.Fatalf("read: %v", err)
	}
	it := idx[0].Items[0]
	if it.Durability != 8000 || it.DurabilityMax != 8000 || it.Defense != 1 || it.AttackMin != 1 || it.AttackMax != 7 {
		t.Fatalf("stats=%+v", it)
	}
	if len(it.Metalware) != 2 || it.Metalware[0] != (IndexMetalware{ID: 4300106, Level: 8}) || it.Metalware[1] != (IndexMetalware{ID: 3501002, Level: 13}) {
		t.Fatalf("metalware=%+v", it.Metalware)
	}
}

// signedStatItems covers negative stats and values stored by older builds:
// protection with the effective range on top, unsigned balance and critical.
func signedStatItems() []packet.InventoryItem {
	return []packet.InventoryItem{
		{ItemID: 1, Qty: 1, Container: "bag", PosX: 0, Protection: -3, Balance: -5, Critical: -2},
		{ItemID: 2, Qty: 1, Container: "bag", PosX: 1, Protection: 800 << 16},
		{ItemID: 3, Qty: 1, Container: "bag", PosX: 2, Protection: 800<<16 | 34},
		{ItemID: 4, Qty: 1, Container: "bag", PosX: 3, Protection: 800<<16 | 0xfffd},
		{ItemID: 5, Qty: 1, Container: "bag", PosX: 4, Balance: 251, Critical: 254},
	}
}

func checkSignedStats(t *testing.T, items []IndexItem) {
	t.Helper()
	got := map[uint32][3]int32{}
	for _, it := range items {
		got[it.ID] = [3]int32{it.Protection, it.Balance, it.Critical}
	}
	want := map[uint32][3]int32{1: {-3, -5, -2}, 2: {0, 0, 0}, 3: {34, 0, 0}, 4: {-3, 0, 0}, 5: {0, -5, -2}}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("protection/balance/critical = %v, want %v", got, want)
	}
}

func TestItemLog_SignedStats(t *testing.T) {
	dir := t.TempDir()
	if err := writeEntityCSVTo(dir, &packet.EntitySnapshot{Name: "a", Items: signedStatItems()}); err != nil {
		t.Fatal(err)
	}
	idx, err := readItemIndexFrom(dir)
	if err != nil {
		t.Fatal(err)
	}
	checkSignedStats(t, idx[0].Items)

	// The export written from the index reads back the same.
	exported := t.TempDir()
	if err := writeIndexEntityCSV(exported, idx[0]); err != nil {
		t.Fatal(err)
	}
	again, err := readItemIndexFrom(exported)
	if err != nil {
		t.Fatal(err)
	}
	checkSignedStats(t, again[0].Items)
}

func TestWriteAndReadItemIndex_AllColumns(t *testing.T) {
	dir := t.TempDir()
	snap := &packet.EntitySnapshot{
		Name: "全欄位測試",
		Items: []packet.InventoryItem{{
			ItemID: 40026, Qty: 1, Container: "bag", PosX: 2, PosY: 5,
			Protection: 3, InjuryMin: 10, InjuryMax: 20, Balance: 55, Critical: 12,
			BagItemID: 999, Pocket: 34,
			PrefixEffects: []packet.EnchantEffect{{Code: 16, Value: 5}},
			SuffixEffects: []packet.EnchantEffect{{Code: 1, Value: -3, CondSkill: 20001, CondRank: 6}},
			BlessEffects:  []packet.EnchantEffect{{Code: 20, Value: 2}},
			RelicEffects:  []packet.EnchantEffect{{Code: 2558, Value: 400}},
			Colors:        [6]uint32{0xffffff, 0x112233, 0, 0, 0, 0xaabbcc},
			Metadata:      "IMROM:4:73003;OWNER:s:地域磨菇;",
		}},
	}
	if err := writeEntityCSVTo(dir, snap); err != nil {
		t.Fatalf("write: %v", err)
	}
	idx, err := readItemIndexFrom(dir)
	if err != nil {
		t.Fatalf("read: %v", err)
	}
	it := idx[0].Items[0]
	if it.Protection != 3 || it.InjuryMin != 10 || it.InjuryMax != 20 || it.Balance != 55 || it.Critical != 12 {
		t.Errorf("stats round-trip=%+v", it)
	}
	if it.BagItemID != 999 || it.Pocket != 34 {
		t.Errorf("bag/pocket=%d/%d want 999/34", it.BagItemID, it.Pocket)
	}
	if len(it.PrefixEffects) != 1 || it.PrefixEffects[0] != (IndexEnchantEffect{Code: 16, Value: 5}) {
		t.Errorf("prefix=%+v", it.PrefixEffects)
	}
	if len(it.SuffixEffects) != 1 || it.SuffixEffects[0] != (IndexEnchantEffect{Code: 1, Value: -3, CondSkill: 20001, CondRank: 6}) {
		t.Errorf("suffix (negative value + cond)=%+v", it.SuffixEffects)
	}
	if len(it.BlessEffects) != 1 || it.BlessEffects[0].Code != 20 {
		t.Errorf("bless=%+v", it.BlessEffects)
	}
	if len(it.RelicEffects) != 1 || it.RelicEffects[0] != (IndexEnchantEffect{Code: 2558, Value: 400}) {
		t.Errorf("relic=%+v", it.RelicEffects)
	}
	if len(it.Colors) != 6 || it.Colors[0] != "ffffff" || it.Colors[1] != "112233" || it.Colors[5] != "aabbcc" {
		t.Errorf("colors=%+v", it.Colors)
	}
	if it.Metadata != "IMROM:4:73003;OWNER:s:地域磨菇;" {
		t.Errorf("metadata=%q", it.Metadata)
	}
}

func TestReadItemIndex_TrueNameFromMeta(t *testing.T) {
	// When the name has illegal chars: the filename is sanitized but the
	// # meta row keeps the true name.
	dir := t.TempDir()
	snap := &packet.EntitySnapshot{Name: "a/b:c", Master: "主人", Items: []packet.InventoryItem{{ItemID: 1}}}
	if err := writeEntityCSVTo(dir, snap); err != nil {
		t.Fatal(err)
	}
	idx, err := readItemIndexFrom(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(idx) != 1 || idx[0].Entity != "a/b:c" || idx[0].Master != "主人" {
		t.Fatalf("want true name a/b:c from # meta, got %+v", idx)
	}
}

func TestReadItemIndex_LegacyCSV(t *testing.T) {
	// Legacy 5-column CSV (no enchant columns) must still read, enchant defaults 0.
	dir := t.TempDir()
	legacy := "# master,someone\nitem_id,qty,container,pos_x,pos_y\n40026,1,main,3,0\n"
	if err := os.WriteFile(filepath.Join(dir, "old.csv"), []byte(legacy), 0o644); err != nil {
		t.Fatal(err)
	}
	idx, err := readItemIndexFrom(dir)
	if err != nil {
		t.Fatalf("read: %v", err)
	}
	if len(idx) != 1 || len(idx[0].Items) != 1 {
		t.Fatalf("unexpected: %+v", idx)
	}
	it := idx[0].Items[0]
	if it.ID != 40026 || it.EnchantPrefix != 0 || it.EnchantSuffix != 0 {
		t.Errorf("legacy row=%+v want id 40026 enchant 0/0", it)
	}
}

func TestReadItemIndex_MissingDir(t *testing.T) {
	idx, err := readItemIndexFrom(filepath.Join(t.TempDir(), "nope"))
	if err != nil {
		t.Fatalf("missing dir should not error: %v", err)
	}
	if len(idx) != 0 {
		t.Fatalf("want empty, got %+v", idx)
	}
}

func TestWriteIndexEntityCSV(t *testing.T) {
	s := testStore(t)
	meta := entityMeta{Id: 500, Name: "小雞", Master: "主人"}
	if err := s.ReplaceStorage(meta, "inventory", []packet.InventoryItem{
		{ItemID: 40026, Qty: 1, Container: "main", PosX: 1, PosY: 0},
	}); err != nil {
		t.Fatalf("ReplaceStorage: %v", err)
	}
	// Same entity id as the inventory owner, so this one entity ends up
	// holding both an inventory item and a bank item (bagName set).
	if err := s.ReplaceBankTab(meta, "bagA", []packet.InventoryItem{
		{ItemID: 99999, Qty: 2, Container: "bank", PosX: 0, PosY: 0},
	}); err != nil {
		t.Fatalf("ReplaceBankTab: %v", err)
	}

	idx, err := s.ReadIndex()
	if err != nil {
		t.Fatalf("ReadIndex: %v", err)
	}
	if len(idx) != 1 || len(idx[0].Items) != 2 {
		t.Fatalf("want 1 entity with 2 items, got %+v", idx)
	}

	outDir := t.TempDir()
	if err := writeIndexEntityCSV(outDir, idx[0]); err != nil {
		t.Fatalf("writeIndexEntityCSV: %v", err)
	}

	path := filepath.Join(outDir, "小雞.csv")
	ent, err := readOneEntityCSV(path)
	if err != nil {
		t.Fatalf("readOneEntityCSV: %v", err)
	}
	if ent.Entity != "小雞" || ent.Master != "主人" || len(ent.Items) != 2 {
		t.Fatalf("unexpected entity: %+v", ent)
	}
	var found40026, found99999 bool
	for _, it := range ent.Items {
		switch it.ID {
		case 40026:
			found40026 = true
			if it.Qty != 1 || it.Container != "main" {
				t.Errorf("item 40026 mismatch: %+v", it)
			}
		case 99999:
			found99999 = true
			if it.Qty != 2 || it.Container != "bank" {
				t.Errorf("item 99999 mismatch: %+v", it)
			}
		}
	}
	if !found40026 || !found99999 {
		t.Fatalf("missing legacy items: %+v", ent.Items)
	}

	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read raw csv: %v", err)
	}
	content := string(raw)
	if !strings.Contains(content, "storage") || !strings.Contains(content, "bag_name") {
		t.Fatalf("header missing storage/bag_name columns: %s", content)
	}
	if !strings.Contains(content, "bank") || !strings.Contains(content, "bagA") {
		t.Fatalf("raw CSV missing bank storage and bag name: %s", content)
	}
}

func TestWriteEntitySnapshot_UsesItemsLogDir(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "items_log")
	old := itemsLogDirPath
	itemsLogDirPath = dir
	defer func() { itemsLogDirPath = old }()

	snap := &packet.EntitySnapshot{Name: "汪汪", Items: []packet.InventoryItem{{ItemID: 7}}}
	if err := writeEntitySnapshot(snap); err != nil {
		t.Fatalf("write: %v", err)
	}
	if _, err := os.Stat(filepath.Join(dir, "汪汪.csv")); err != nil {
		t.Fatalf("csv not written: %v", err)
	}
}

func TestIndexItemFromInventory_OldMetalwareAndAwakening(t *testing.T) {
	got, err := json.Marshal(indexItemFromInventory(packet.InventoryItem{
		ItemID: 17872,
		Metalware: []packet.MetalwareEntry{
			{Level: 20, SkillEffect: &packet.SkillEffect{Code: 155, Skill: 54306, Var: 2}},
			{Level: 4, SkillEffect: &packet.SkillEffect{Code: 93}},
			{AbilityID: 4300106, Level: 8},
		},
		Awakening: []packet.Awakening{{Code: 155, Level: 20, Skill: 54307}},
	}))
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		`"metalware":[{"id":0,"level":20,"code":155,"skill":54306,"var":2},{"id":0,"level":4,"code":93,"skill":0,"var":0},{"id":4300106,"level":8}]`,
		`"awakening":[{"code":155,"level":20,"skill":54307,"var":0}]`,
	} {
		if !strings.Contains(string(got), want) {
			t.Fatalf("json=%s missing %s", got, want)
		}
	}
	plain, err := json.Marshal(indexItemFromInventory(packet.InventoryItem{ItemID: 1}))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(plain), "awakening") || strings.Contains(string(plain), "metalware") {
		t.Fatalf("json=%s", plain)
	}
}
