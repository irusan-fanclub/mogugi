package app

import (
	"bytes"
	"database/sql"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"testing/fstest"
)

func TestGameDataDirEnvOverride(t *testing.T) {
	t.Setenv("MOGUGI_GAMEDATA_DIR", `C:\tmp\gd`)
	t.Setenv("MOGUGI_DATA_DIR", `C:\tmp\data`)
	if got := GameDataDir(); got != `C:\tmp\gd` {
		t.Fatalf("GameDataDir=%q", got)
	}
}

func TestGameDataDirDefaultsToExeDir(t *testing.T) {
	t.Setenv("MOGUGI_GAMEDATA_DIR", "")
	// MOGUGI_DATA_DIR is for runtime data; game data stays next to the exe.
	t.Setenv("MOGUGI_DATA_DIR", `C:\tmp\data`)
	exe, err := os.Executable()
	if err != nil {
		t.Skip(err)
	}
	if got, want := GameDataDir(), filepath.Join(filepath.Dir(exe), "gamedata"); got != want {
		t.Fatalf("GameDataDir=%q want %q", got, want)
	}
}

var testPNG = []byte("\x89PNG\r\n\x1a\nfake")

// writeIconsDb builds a tiny icons.sqlite with skill 1 and cc 7 sharing one icon.
func writeIconsDb(t *testing.T, dir string) {
	t.Helper()
	db, err := sql.Open("sqlite", filepath.Join(dir, gameDataIconsFile))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	for _, q := range []string{
		`CREATE TABLE icon (icon_id INTEGER PRIMARY KEY, png BLOB NOT NULL)`,
		`CREATE TABLE map (kind TEXT NOT NULL, id INTEGER NOT NULL, icon_id INTEGER NOT NULL, PRIMARY KEY (kind, id)) WITHOUT ROWID`,
	} {
		if _, err := db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := db.Exec(`INSERT INTO icon VALUES (5, ?)`, testPNG); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO map VALUES ('skill', 1, 5), ('cc', 7, 5)`); err != nil {
		t.Fatal(err)
	}
}

// testGameDataMux mirrors NewMux: game data first, then a fake embed at "/".
func testGameDataMux(t *testing.T, dir string) *http.ServeMux {
	gd := newGameData(dir)
	t.Cleanup(gd.close)
	mux := http.NewServeMux()
	gd.register(mux)
	embed := fstest.MapFS{"icons/arcana/icon_arcana_1.png": {Data: []byte("arcana")}}
	mux.Handle("/", http.FileServer(http.FS(embed)))
	return mux
}

func get(mux http.Handler, path string) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
	return rec
}

func TestGameDataIcons(t *testing.T) {
	dir := t.TempDir()
	writeIconsDb(t, dir)
	mux := testGameDataMux(t, dir)

	for _, p := range []string{"/icons/skill/1.png", "/icons/cc/7.png"} {
		rec := get(mux, p)
		if rec.Code != http.StatusOK || !bytes.Equal(rec.Body.Bytes(), testPNG) {
			t.Fatalf("%s: %d %q", p, rec.Code, rec.Body.Bytes())
		}
		if rec.Header().Get("Content-Type") != "image/png" || rec.Header().Get("Cache-Control") != "no-cache" {
			t.Fatalf("%s: headers %v", p, rec.Header())
		}
	}
	for _, p := range []string{"/icons/skill/2.png", "/icons/item/1.png", "/icons/skill/abc.png", "/icons/skill/1.jpg",
		"/icons/skill/+1.png", "/icons/skill/-1.png", "/icons/skill/01.png", "/icons/skill/1.0.png", "/icons/skill/.png"} {
		if rec := get(mux, p); rec.Code != http.StatusNotFound {
			t.Fatalf("%s: want 404, got %d", p, rec.Code)
		}
	}
	rec := get(mux, "/icons/arcana/icon_arcana_1.png")
	if rec.Code != http.StatusOK || rec.Body.String() != "arcana" {
		t.Fatalf("arcana fall-through: %d %q", rec.Code, rec.Body.String())
	}
}

func TestGameDataMissingFiles(t *testing.T) {
	dir := t.TempDir()
	mux := testGameDataMux(t, dir)
	for _, p := range []string{"/icons/skill/1.png", "/db/mabi_tw.sqlite"} {
		if rec := get(mux, p); rec.Code != http.StatusNotFound {
			t.Fatalf("%s: want 404, got %d", p, rec.Code)
		}
	}
	// Arcana still comes from the embed.
	if rec := get(mux, "/icons/arcana/icon_arcana_1.png"); rec.Code != http.StatusOK {
		t.Fatalf("arcana: %d", rec.Code)
	}
	// Files dropped in later are picked up without a restart.
	writeIconsDb(t, dir)
	if rec := get(mux, "/icons/skill/1.png"); rec.Code != http.StatusOK {
		t.Fatalf("icons after install: %d", rec.Code)
	}
}

func TestGameDataDb(t *testing.T) {
	dir := t.TempDir()
	want := []byte("SQLite format 3\x00lean")
	if err := os.WriteFile(filepath.Join(dir, gameDataDbFile), want, 0o644); err != nil {
		t.Fatal(err)
	}
	rec := get(testGameDataMux(t, dir), "/db/mabi_tw.sqlite")
	if rec.Code != http.StatusOK || !bytes.Equal(rec.Body.Bytes(), want) {
		t.Fatalf("db: %d %q", rec.Code, rec.Body.Bytes())
	}
	if rec.Header().Get("Last-Modified") == "" {
		t.Fatalf("db: no Last-Modified")
	}
}

// The db is opened per request, so NewMux's handler leaves no handle on the temp dir.
func TestNewMuxServesGameDataFromEnvDir(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("MOGUGI_GAMEDATA_DIR", dir)
	mux := NewMux(newEventPublisher(t.Context(), nil))
	if rec := get(mux, "/db/mabi_tw.sqlite"); rec.Code != http.StatusNotFound {
		t.Fatalf("NewMux db before install: %d", rec.Code)
	}
	if err := os.WriteFile(filepath.Join(dir, gameDataDbFile), []byte("db"), 0o644); err != nil {
		t.Fatal(err)
	}
	if rec := get(mux, "/db/mabi_tw.sqlite"); rec.Code != http.StatusOK {
		t.Fatalf("NewMux db: %d", rec.Code)
	}
}

func TestGameDataIconQueryErrorLoggedOnce(t *testing.T) {
	dir := t.TempDir()
	// A valid sqlite file without the map table: it opens, every query fails.
	db, err := sql.Open("sqlite", filepath.Join(dir, gameDataIconsFile))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`CREATE TABLE icon (icon_id INTEGER PRIMARY KEY)`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	gd := newGameData(dir)
	t.Cleanup(gd.close)
	mux := http.NewServeMux()
	gd.register(mux)
	key := gameDataIconsFile + ":query"
	for i := 0; i < 3; i++ {
		if rec := get(mux, "/icons/skill/1.png"); rec.Code != http.StatusNotFound {
			t.Fatalf("request %d: want 404, got %d", i, rec.Code)
		}
		gd.mu.Lock()
		logged := gd.logged[key]
		gd.mu.Unlock()
		if !logged {
			t.Fatalf("request %d: query error not recorded in the once-guard", i)
		}
	}
}

func TestCloseGameDataIconsHoldsUntilReopen(t *testing.T) {
	dir := t.TempDir()
	writeIconsDb(t, dir)
	t.Setenv("MOGUGI_GAMEDATA_DIR", dir)
	mux := NewMux(newEventPublisher(t.Context(), nil))
	gd := liveGameData.Load()
	t.Cleanup(func() { ReopenGameDataIcons(); gd.close() })
	if rec := get(mux, "/icons/skill/1.png"); rec.Code != http.StatusOK {
		t.Fatalf("before close: %d", rec.Code)
	}
	CloseGameDataIcons()
	if rec := get(mux, "/icons/skill/1.png"); rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("during update: want 503, got %d", rec.Code)
	}
	gd.mu.Lock()
	reopened := gd.icons != nil
	gd.mu.Unlock()
	if reopened {
		t.Fatal("icons.sqlite reopened during update")
	}
	ReopenGameDataIcons()
	if rec := get(mux, "/icons/skill/1.png"); rec.Code != http.StatusOK {
		t.Fatalf("after reopen: %d", rec.Code)
	}
}

func TestGameDataIconNotModifiedSkipsQuery(t *testing.T) {
	dir := t.TempDir()
	writeIconsDb(t, dir)
	mux := testGameDataMux(t, dir)
	lm := get(mux, "/icons/skill/1.png").Header().Get("Last-Modified")
	if lm == "" {
		t.Fatal("no Last-Modified")
	}
	// Id 999 has no row: a 304 proves the query never ran.
	req := httptest.NewRequest(http.MethodGet, "/icons/skill/999.png", nil)
	req.Header.Set("If-Modified-Since", lm)
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotModified || rec.Header().Get("Last-Modified") != lm {
		t.Fatalf("got %d, Last-Modified %q", rec.Code, rec.Header().Get("Last-Modified"))
	}
	req = httptest.NewRequest(http.MethodGet, "/icons/skill/1.png", nil)
	req.Header.Set("If-Modified-Since", "Mon, 01 Jan 2001 00:00:00 GMT")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("stale IMS: %d", rec.Code)
	}
}
