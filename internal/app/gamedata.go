package app

import (
	"bytes"
	"database/sql"
	"errors"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	_ "modernc.org/sqlite"
)

const (
	gameDataDbFile    = "mabi_tw.sqlite"
	gameDataIconsFile = "icons.sqlite"
)

// iconKinds are the icon folders served from icons.sqlite; any other
// /icons/ path (arcana) falls through to the embedded files.
var iconKinds = []string{"skill", "cc", "item", "title"}

// GameDataDir is the game data shipped next to the exe: MOGUGI_GAMEDATA_DIR
// if set, else <exe dir>/gamedata. Program data, so MOGUGI_DATA_DIR is ignored.
func GameDataDir() string {
	if dir := strings.TrimSpace(os.Getenv("MOGUGI_GAMEDATA_DIR")); dir != "" {
		return dir
	}
	if exe, err := os.Executable(); err == nil {
		return filepath.Join(filepath.Dir(exe), "gamedata")
	}
	return "gamedata"
}

// gameData serves the lean db and the icons from one gamedata dir.
type gameData struct {
	dir string

	mu      sync.Mutex
	icons   *sql.DB
	iconsAt time.Time
	// updating keeps icons.sqlite closed while an update replaces it.
	updating bool
	logged   map[string]bool
}

func newGameData(dir string) *gameData {
	return &gameData{dir: dir, logged: map[string]bool{}}
}

// register mounts /db/mabi_tw.sqlite and /icons/{kind}/ ahead of the "/" embed.
func (g *gameData) register(mux *http.ServeMux) {
	mux.HandleFunc("/db/"+gameDataDbFile, g.serveDb)
	for _, k := range iconKinds {
		mux.Handle("/icons/"+k+"/", g.iconHandler(k))
	}
}

// checkAtStartup logs each missing file once, so a broken install shows up in the log.
func (g *gameData) checkAtStartup() {
	for _, f := range []string{gameDataDbFile, gameDataIconsFile} {
		if _, err := os.Stat(filepath.Join(g.dir, f)); err != nil {
			g.logMissing(f, err)
		}
	}
}

func (g *gameData) logMissing(file string, err error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.logged[file] {
		return
	}
	g.logged[file] = true
	logger.Printf("gamedata: %s unavailable: %v", filepath.Join(g.dir, file), err)
}

// logQueryError logs the first icons.sqlite query failure only, so a corrupt
// file does not flood the log on every request.
func (g *gameData) logQueryError(kind string, id int64, err error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	const key = gameDataIconsFile + ":query"
	if g.logged[key] {
		return
	}
	g.logged[key] = true
	logger.Printf("gamedata: icon %s/%d: %v (further query errors suppressed)", kind, id, err)
}

func (g *gameData) serveDb(w http.ResponseWriter, r *http.Request) {
	f, err := os.Open(filepath.Join(g.dir, gameDataDbFile))
	if err != nil {
		g.logMissing(gameDataDbFile, err)
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		http.NotFound(w, r)
		return
	}
	// Revalidate each launch: a 304 is cheap, a stale db after an update is not.
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Content-Type", "application/vnd.sqlite3")
	http.ServeContent(w, r, gameDataDbFile, st.ModTime(), f)
}

var errIconsUpdating = errors.New("icons.sqlite is being updated")

// openIcons opens icons.sqlite read-only on first use and keeps it open.
// A missing file is retried on the next request, so dropping it in later works.
func (g *gameData) openIcons() (*sql.DB, time.Time, error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.updating {
		return nil, time.Time{}, errIconsUpdating
	}
	if g.icons != nil {
		return g.icons, g.iconsAt, nil
	}
	p := filepath.Join(g.dir, gameDataIconsFile)
	st, err := os.Stat(p)
	if err != nil {
		return nil, time.Time{}, err
	}
	abs, err := filepath.Abs(p)
	if err != nil {
		return nil, time.Time{}, err
	}
	// immutable: never written in place. The handle stays open until
	// CloseGameDataIcons, which an update calls before replacing the file.
	u := url.URL{Scheme: "file", Path: "/" + strings.TrimPrefix(filepath.ToSlash(abs), "/"), RawQuery: "mode=ro&immutable=1"}
	db, err := sql.Open("sqlite", u.String())
	if err != nil {
		return nil, time.Time{}, err
	}
	if err := db.Ping(); err != nil {
		db.Close()
		return nil, time.Time{}, err
	}
	g.icons, g.iconsAt = db, st.ModTime()
	return db, g.iconsAt, nil
}

// close releases icons.sqlite (tests remove the temp dir afterwards).
func (g *gameData) close() {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.icons != nil {
		g.icons.Close()
		g.icons = nil
	}
}

// liveGameData is the instance the server mux serves from.
var liveGameData atomic.Pointer[gameData]

// CloseGameDataIcons releases icons.sqlite and keeps it closed (icon
// requests get 503) until ReopenGameDataIcons, so an update can replace it.
func CloseGameDataIcons() {
	if g := liveGameData.Load(); g != nil {
		g.mu.Lock()
		g.updating = true
		g.mu.Unlock()
		g.close()
	}
}

// ReopenGameDataIcons lets icon requests open icons.sqlite again after a failed update.
func ReopenGameDataIcons() {
	if g := liveGameData.Load(); g != nil {
		g.mu.Lock()
		g.updating = false
		g.mu.Unlock()
	}
}

// iconNameRe is canonical decimal ids only: no sign, no leading zero.
var iconNameRe = regexp.MustCompile(`^[1-9][0-9]*\.png$`)

func (g *gameData) iconHandler(kind string) http.Handler {
	prefix := "/icons/" + kind + "/"
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimPrefix(r.URL.Path, prefix)
		if !iconNameRe.MatchString(name) {
			http.NotFound(w, r)
			return
		}
		id, err := strconv.ParseInt(strings.TrimSuffix(name, ".png"), 10, 64)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		db, modTime, err := g.openIcons()
		if errors.Is(err, errIconsUpdating) {
			http.Error(w, "updating", http.StatusServiceUnavailable)
			return
		}
		if err != nil {
			g.logMissing(gameDataIconsFile, err)
			http.NotFound(w, r)
			return
		}
		if iconNotModified(w, r, modTime) {
			return
		}
		var png []byte
		err = db.QueryRowContext(r.Context(),
			`SELECT i.png FROM map m JOIN icon i ON i.icon_id = m.icon_id WHERE m.kind = ? AND m.id = ?`,
			kind, id).Scan(&png)
		if err != nil {
			if !errors.Is(err, sql.ErrNoRows) {
				g.logQueryError(kind, id, err)
			}
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("Content-Type", "image/png")
		http.ServeContent(w, r, name, modTime, bytes.NewReader(png))
	})
}

// iconNotModified answers 304 from the db mtime alone, as http.ServeContent
// would (second precision), so a cached icon never costs a query.
func iconNotModified(w http.ResponseWriter, r *http.Request, modTime time.Time) bool {
	if modTime.IsZero() || (r.Method != http.MethodGet && r.Method != http.MethodHead) {
		return false
	}
	t, err := http.ParseTime(r.Header.Get("If-Modified-Since"))
	if err != nil || modTime.Truncate(time.Second).After(t) {
		return false
	}
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Last-Modified", modTime.UTC().Format(http.TimeFormat))
	w.WriteHeader(http.StatusNotModified)
	return true
}
