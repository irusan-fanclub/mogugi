package app

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/irusan-fanclub/mogugi/lib/packet"
)

func TestBagPocketRoundTripsThroughStore(t *testing.T) {
	s := testStore(t)
	items := []packet.InventoryItem{{ItemID: 5500008, Qty: 1, Container: "bag", BagPocket: 102}, {ItemID: 1, Qty: 1}}
	if err := s.ReplaceStorage(entityMeta{Id: 1, Name: "A"}, "inventory", items); err != nil {
		t.Fatal(err)
	}
	acct := entityMeta{Id: bankEntityId("acct"), Name: bankEntityName("acct")}
	if err := s.ReplaceBankTab(acct, "tab", items[:1]); err != nil {
		t.Fatal(err)
	}
	idx, err := s.ReadIndex()
	if err != nil {
		t.Fatal(err)
	}
	n := 0
	for _, e := range idx {
		for _, it := range e.Items {
			if it.ID == 5500008 {
				n++
				if it.BagPocket != 102 {
					t.Fatalf("%s: BagPocket=%d want 102", e.Entity, it.BagPocket)
				}
			} else if it.BagPocket != 0 {
				t.Fatalf("non-bag BagPocket=%d", it.BagPocket)
			}
		}
	}
	if n != 2 {
		t.Fatalf("bag rows=%d want 2 (inventory+bank)", n)
	}
	b, _ := json.Marshal(indexItemFromInventory(items[0]))
	if !strings.Contains(string(b), `"bagPocket":102`) {
		t.Fatalf("json missing bagPocket: %s", b)
	}
}

func TestMigrateBagPocketOldSchemaTwice(t *testing.T) {
	path := filepath.Join(t.TempDir(), "items.db")
	s, err := openItemStore(path)
	if err != nil {
		t.Fatal(err)
	}
	// Drop the column to mimic a db created by an older build.
	for _, q := range []string{
		`ALTER TABLE items DROP COLUMN bag_pocket`,
		`INSERT INTO entities (id,name,updated_at) VALUES (7,'old',0)`,
		`INSERT INTO items (entity_id,storage,item_id) VALUES (7,'inventory',9)`,
	} {
		if _, err := s.db.Exec(q); err != nil {
			t.Fatalf("%s: %v", q, err)
		}
	}
	s.Close()
	for i := 0; i < 2; i++ {
		s, err = openItemStore(path)
		if err != nil {
			t.Fatalf("reopen %d: %v", i, err)
		}
		if err := migrateBagPocket(s.db); err != nil {
			t.Fatalf("explicit migrate: %v", err)
		}
		idx, err := s.ReadIndex()
		if err != nil || len(idx) != 1 || len(idx[0].Items) != 1 || idx[0].Items[0].BagPocket != 0 {
			t.Fatalf("read after migrate: %v %+v", err, idx)
		}
		s.Close()
	}
}

func TestCSVCarriesBagPocket(t *testing.T) {
	dir := t.TempDir()
	snap := &packet.EntitySnapshot{Name: "A", Items: []packet.InventoryItem{{ItemID: 5500008, Qty: 1, Container: "bag", BagPocket: 102}}}
	if err := writeEntityCSVTo(dir, snap); err != nil {
		t.Fatal(err)
	}
	idx, err := readItemIndexFrom(dir)
	if err != nil || len(idx) != 1 || idx[0].Items[0].BagPocket != 102 {
		t.Fatalf("snapshot csv round trip: %v %+v", err, idx)
	}
	out := t.TempDir()
	if err := writeIndexEntityCSV(out, idx[0]); err != nil {
		t.Fatal(err)
	}
	idx2, err := readItemIndexFrom(out)
	if err != nil || len(idx2) != 1 || idx2[0].Items[0].BagPocket != 102 {
		t.Fatalf("index csv round trip: %v %+v", err, idx2)
	}
	raw, _ := os.ReadFile(filepath.Join(dir, "A.csv"))
	if !strings.Contains(string(raw), "bag_pocket") {
		t.Fatalf("header lacks bag_pocket: %s", raw)
	}
}
