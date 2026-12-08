package app

import "testing"

// Two processes opening an old db at once: the loser's ALTER fails with
// "duplicate column name", which must be treated as success.
func TestIsDuplicateColumnError(t *testing.T) {
	s := testStore(t)
	_, err := s.db.Exec(`ALTER TABLE items ADD COLUMN bag_pocket INTEGER NOT NULL DEFAULT 0`)
	if err == nil || !isDuplicateColumn(err) {
		t.Fatalf("err=%v, want duplicate column error", err)
	}
	if isDuplicateColumn(nil) {
		t.Fatal("nil is not a duplicate column error")
	}
}
