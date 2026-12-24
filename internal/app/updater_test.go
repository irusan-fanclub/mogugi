package app

import (
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/mickey9910326/mogugi/lib/update"
)

type updFixture struct {
	srv     *httptest.Server
	pubHex  string
	exeDir  string
	gameDir string
	body    []byte
	feed    []byte
	served  []byte                    // bytes served for the exe
	exeFn   func(http.ResponseWriter) // overrides served when set
}

func sum(b []byte) string { h := sha256.Sum256(b); return hex.EncodeToString(h[:]) }

func signFeed(priv ed25519.PrivateKey, payload []byte) []byte {
	sig := base64.RawURLEncoding.EncodeToString(ed25519.Sign(priv, payload))
	out, _ := json.Marshal(map[string]any{"payload": json.RawMessage(payload), "sig": sig})
	return out
}

func newUpdFixture(t *testing.T, exeBody, served []byte, gate chan struct{}) *updFixture {
	t.Helper()
	pub, priv, _ := ed25519.GenerateKey(nil)
	fx := &updFixture{pubHex: hex.EncodeToString(pub), exeDir: t.TempDir(), gameDir: t.TempDir(), served: served}
	mux := http.NewServeMux()
	var exeSrv *httptest.Server
	mux.HandleFunc("/mogugi/update.json", func(w http.ResponseWriter, r *http.Request) { w.Write(fx.feed) })
	mux.HandleFunc("/f/mogugi_9.9.9.exe", func(w http.ResponseWriter, r *http.Request) {
		if gate != nil {
			<-gate
		}
		if fx.exeFn != nil {
			fx.exeFn(w)
			return
		}
		w.Write(fx.served)
	})
	exeSrv = httptest.NewServer(mux)
	t.Cleanup(exeSrv.Close)
	fx.srv = exeSrv
	payload, _ := json.Marshal(update.Feed{Schema: 1, App: &update.AppRelease{Version: "9.9.9", Notes: "n", Files: []update.File{
		{Name: "mogugi_9.9.9.exe", URL: exeSrv.URL + "/f/mogugi_9.9.9.exe", Size: int64(len(exeBody)), SHA256: sum(exeBody)},
	}}})
	fx.feed = signFeed(priv, payload)
	return fx
}

func (fx *updFixture) updater() *Updater {
	u := newUpdater(fx.srv.URL+"/mogugi/update.json", "1.0.0", fx.exeDir, fx.gameDir, fx.srv.Client())
	u.pubHex, u.hosts, u.enabled = fx.pubHex, []string{"127.0.0.1"}, true
	return u
}

func TestUpdaterCheckAvailable(t *testing.T) {
	body := []byte("exe-bytes")
	st := newUpdFixture(t, body, body, nil).updater().Check(context.Background())
	if st.State != UpdateAvailable || st.Available == nil || st.Available.App.Version != "9.9.9" || st.Current.App != "1.0.0" {
		t.Fatalf("status = %+v", st)
	}
}

func TestUpdaterBadSigIsNoUpdate(t *testing.T) {
	body := []byte("exe-bytes")
	fx := newUpdFixture(t, body, body, nil)
	fx.feed = []byte(strings.Replace(string(fx.feed), `"9.9.9"`, `"9.9.8"`, 1))
	u := fx.updater()
	if st := u.check(context.Background(), false); st.State != UpdateIdle || st.Available != nil {
		t.Fatalf("auto check: %+v", st)
	}
	if st := u.Check(context.Background()); st.State != UpdateError || st.Error != "檢查更新失敗" {
		t.Fatalf("manual check: %+v", st)
	}
}

func TestUpdaterDownloadVerifies(t *testing.T) {
	body := []byte("exe-bytes")
	bad := []byte("exe-bytez")
	fx := newUpdFixture(t, body, bad, nil)
	u := fx.updater()
	u.Check(context.Background())
	st := u.Start(context.Background())
	if st.State != UpdateError || st.Error != "更新失敗：下載的檔案驗證失敗" {
		t.Fatalf("status = %+v", st)
	}
	left, _ := filepath.Glob(filepath.Join(fx.exeDir, ".mogugi-update", "staging", "*"))
	if len(left) != 0 {
		t.Fatalf("staged files remain: %v", left)
	}
}

func TestUpdaterStartWithoutHookStopsReady(t *testing.T) {
	body := []byte("exe-bytes")
	fx := newUpdFixture(t, body, body, nil)
	old := ApplyHook
	ApplyHook = nil
	defer func() { ApplyHook = old }()
	u := fx.updater()
	u.Check(context.Background())
	st := u.Start(context.Background())
	if st.State != UpdateReady || st.Error != "更新失敗：此模式不支援自動更新" || st.Progress.Done != int64(len(body)) {
		t.Fatalf("status = %+v", st)
	}
	if _, err := os.Stat(filepath.Join(fx.exeDir, ".mogugi-update", "staging", "mogugi_9.9.9.exe")); err != nil {
		t.Fatal(err)
	}
}

func TestUpdaterApplyHookError(t *testing.T) {
	body := []byte("exe-bytes")
	fx := newUpdFixture(t, body, body, nil)
	old := ApplyHook
	var gotDir string
	ApplyHook = func(p update.Plan, dir string) error { gotDir = dir; return os.ErrPermission }
	defer func() { ApplyHook = old }()
	u := fx.updater()
	u.Check(context.Background())
	st := u.Start(context.Background())
	if st.State != UpdateError || !strings.HasPrefix(st.Error, "更新失敗：") || gotDir != filepath.Join(fx.exeDir, ".mogugi-update", "staging") {
		t.Fatalf("status = %+v dir=%s", st, gotDir)
	}
}

func TestUpdaterSecondStartIsNoop(t *testing.T) {
	body := []byte("exe-bytes")
	gate := make(chan struct{})
	fx := newUpdFixture(t, body, body, gate)
	old := ApplyHook
	ApplyHook = func(update.Plan, string) error { return nil }
	defer func() { ApplyHook = old }()
	u := fx.updater()
	u.Check(context.Background())
	var wg sync.WaitGroup
	wg.Add(1)
	go func() { defer wg.Done(); u.Start(context.Background()) }()
	deadline := time.Now().Add(3 * time.Second)
	for u.Status().State != UpdateDownloading && time.Now().Before(deadline) {
		time.Sleep(5 * time.Millisecond)
	}
	if st := u.Start(context.Background()); st.State != UpdateDownloading {
		t.Fatalf("second start: %+v", st)
	}
	if st := u.Check(context.Background()); st.State != UpdateDownloading {
		t.Fatalf("check during download: %+v", st)
	}
	close(gate)
	wg.Wait()
	if st := u.Status(); st.State != UpdateApplying {
		t.Fatalf("final: %+v", st)
	}
}

func TestUpdaterStagingNotWritable(t *testing.T) {
	body := []byte("exe-bytes")
	fx := newUpdFixture(t, body, body, nil)
	file := filepath.Join(t.TempDir(), "afile")
	os.WriteFile(file, nil, 0o644)
	fx.exeDir = file
	u := fx.updater()
	u.Check(context.Background())
	if st := u.Start(context.Background()); st.State != UpdateError || st.Error != "更新失敗：無法寫入 mogugi 資料夾" {
		t.Fatalf("status = %+v", st)
	}
}

func TestUpdaterDisabled(t *testing.T) {
	fx := newUpdFixture(t, []byte("x"), []byte("x"), nil)
	u := fx.updater()
	u.enabled = false
	if st := u.Check(context.Background()); st.State != UpdateDisabled {
		t.Fatalf("check: %+v", st)
	}
	if st := u.Start(context.Background()); st.State != UpdateDisabled {
		t.Fatalf("start: %+v", st)
	}
}

func TestUpdaterLoopSkipsWhenOff(t *testing.T) {
	body := []byte("exe-bytes")
	u := newUpdFixture(t, body, body, nil).updater()
	u.firstDelay, u.interval = time.Millisecond, time.Hour
	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()
	u.Loop(ctx, func() bool { return false })
	if u.Status().CheckedAt != 0 {
		t.Fatal("checked while off")
	}
	u.version = "dev"
	done := make(chan struct{})
	go func() { u.Loop(context.Background(), func() bool { return true }); close(done) }()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("dev Loop did not return")
	}
	if u.Status().CheckedAt != 0 {
		t.Fatal("dev build checked")
	}
}

func TestUpdaterLoopChecksWhenOn(t *testing.T) {
	body := []byte("exe-bytes")
	u := newUpdFixture(t, body, body, nil).updater()
	u.firstDelay, u.interval = time.Millisecond, time.Hour
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go u.Loop(ctx, func() bool { return true })
	deadline := time.Now().Add(3 * time.Second)
	for u.Status().State != UpdateAvailable && time.Now().Before(deadline) {
		time.Sleep(5 * time.Millisecond)
	}
	if u.Status().State != UpdateAvailable {
		t.Fatalf("loop never checked: %+v", u.Status())
	}
}

func TestUpdaterFeedSizeCap(t *testing.T) {
	body := []byte("exe-bytes")
	fx := newUpdFixture(t, body, body, nil)
	valid := fx.feed
	u := fx.updater()
	if st := u.check(context.Background(), false); st.State != UpdateAvailable {
		t.Fatalf("under the cap: %+v", st)
	}
	// Trailing whitespace keeps the JSON and signature valid; only the size is wrong.
	fx.feed = append(append([]byte{}, valid...), []byte(strings.Repeat(" ", 64<<10+1-len(valid)))...)
	if len(fx.feed) != 64<<10+1 {
		t.Fatalf("feed is %d bytes", len(fx.feed))
	}
	u = fx.updater()
	if st := u.check(context.Background(), false); st.State != UpdateIdle || st.Available != nil {
		t.Fatalf("over the cap: %+v", st)
	}
}

func TestUpdaterWrongLengthDownloadFails(t *testing.T) {
	body := []byte("exe-bytes")
	for name, served := range map[string][]byte{"short": body[:4], "long": append(append([]byte{}, body...), "more"...)} {
		fx := newUpdFixture(t, body, served, nil)
		old := ApplyHook
		ApplyHook = func(update.Plan, string) error { t.Error("hook called"); return nil }
		u := fx.updater()
		u.Check(context.Background())
		st := u.Start(context.Background())
		ApplyHook = old
		if st.State != UpdateError || st.Error != "更新失敗：下載的檔案驗證失敗" {
			t.Fatalf("%s: %+v", name, st)
		}
		left, _ := filepath.Glob(filepath.Join(fx.exeDir, ".mogugi-update", "staging", "*"))
		if len(left) != 0 {
			t.Fatalf("%s: staged files remain: %v", name, left)
		}
	}
}

func waitState(u *Updater, want UpdateState) UpdateStatus {
	deadline := time.Now().Add(3 * time.Second)
	for u.Status().State != want && time.Now().Before(deadline) {
		time.Sleep(5 * time.Millisecond)
	}
	return u.Status()
}

func TestUpdaterStartAsyncReachesReady(t *testing.T) {
	body := []byte("exe-bytes")
	old := ApplyHook
	ApplyHook = nil
	defer func() { ApplyHook = old }()
	u := newUpdFixture(t, body, body, nil).updater()
	u.Check(context.Background())
	if st := u.StartAsync(context.Background()); st.State != UpdateDownloading {
		t.Fatalf("immediate state = %s", st.State)
	}
	if st := waitState(u, UpdateReady); st.State != UpdateReady {
		t.Fatalf("status = %+v", st)
	}
}

func TestUpdaterStartAsyncCallsHook(t *testing.T) {
	body := []byte("exe-bytes")
	called := make(chan struct{})
	old := ApplyHook
	ApplyHook = func(update.Plan, string) error { close(called); return nil }
	defer func() { ApplyHook = old }()
	u := newUpdFixture(t, body, body, nil).updater()
	u.Check(context.Background())
	u.StartAsync(context.Background())
	select {
	case <-called:
	case <-time.After(3 * time.Second):
		t.Fatal("hook not called")
	}
}

func TestUpdaterEnabledRules(t *testing.T) {
	old := ReleaseBuild
	defer func() { ReleaseBuild = old }()
	for _, tc := range []struct {
		rb, feed string
		want     bool
	}{
		{"", "", false}, {"1", "", true}, {"", "http://127.0.0.1:1/u.json", true},
		{"1", "http://127.0.0.1:1/u.json", true}, {"", "://bad", false}, {"", "nohost", false},
	} {
		ReleaseBuild = tc.rb
		t.Setenv("MOGUGI_UPDATE_FEED", tc.feed)
		t.Setenv("MOGUGI_UPDATE_PUBKEY", "abcd")
		if got := newUpdater(defaultFeedURL, "1.0.0", "", "", nil).enabled; got != tc.want {
			t.Errorf("rb=%q feed=%q: enabled=%v, want %v", tc.rb, tc.feed, got, tc.want)
		}
	}
}

func TestRedirectPolicy(t *testing.T) {
	p := redirectPolicy(append(slices.Clone(update.DefaultHosts), "127.0.0.1"))
	req := func(u string) *http.Request { r, _ := http.NewRequest("GET", u, nil); return r }
	cases := []struct {
		url string
		via int
		ok  bool
	}{
		{"https://CDN.elden-mogu.com/x", 1, true},
		{"https://cdn.moguforge.com/x", 1, true},
		{"http://cdn.elden-mogu.com/x", 1, false},
		{"https://evil.example/x", 1, false},
		{"http://127.0.0.1:80/x", 1, true},
		{"https://cdn.elden-mogu.com/x", 10, false},
		{"https://cdn.elden-mogu.com/x", 9, true},
	}
	for _, c := range cases {
		if err := p(req(c.url), make([]*http.Request, c.via)); (err == nil) != c.ok {
			t.Errorf("%s via=%d: err=%v, want ok=%v", c.url, c.via, err, c.ok)
		}
	}
}

func TestUpdaterRejectsForeignRedirect(t *testing.T) {
	body := []byte("exe-bytes")
	fx := newUpdFixture(t, body, body, nil)
	foreign := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.Write(fx.feed) }))
	defer foreign.Close()
	redir := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, strings.Replace(foreign.URL, "127.0.0.1", "localhost", 1), http.StatusFound)
	}))
	defer redir.Close()
	u := fx.updater()
	u.client = newUpdateClient([]string{"127.0.0.1"})
	u.feedURL = redir.URL
	if st := u.Check(context.Background()); st.State != UpdateError {
		t.Fatalf("redirect to foreign host was followed: %+v", st)
	}
}

func TestUpdateApiPostRejectsNonLoopback(t *testing.T) {
	h := updateHandler((*Updater).Check)
	mk := func(addr, ct string) *http.Request {
		r := httptest.NewRequest(http.MethodPost, "/api/update/check", nil)
		r.RemoteAddr, r.Host = addr, "127.0.0.1:8080"
		if ct != "" {
			r.Header.Set("Content-Type", ct)
		}
		return r
	}
	for _, ct := range []string{"", "text/plain", "application/x-www-form-urlencoded", "multipart/form-data"} {
		w := httptest.NewRecorder()
		h(w, mk("127.0.0.1:1", ct))
		if w.Code != http.StatusUnsupportedMediaType {
			t.Errorf("content-type %q: code %d, want 415", ct, w.Code)
		}
	}
	for _, tc := range []struct {
		addr string
		want int
	}{{"192.168.1.5:5555", http.StatusForbidden}, {"[::1]:5555", http.StatusOK}, {"127.0.0.1:5555", http.StatusOK}} {
		w := httptest.NewRecorder()
		h(w, mk(tc.addr, "application/json; charset=utf-8"))
		if w.Code != tc.want {
			t.Errorf("%s: code %d, want %d", tc.addr, w.Code, tc.want)
		}
	}
	w := httptest.NewRecorder()
	updateHandler(nil)(w, httptest.NewRequest(http.MethodGet, "/api/update", nil))
	var st UpdateStatus
	if json.Unmarshal(w.Body.Bytes(), &st) != nil || st.State != UpdateDisabled {
		t.Fatalf("nil updater get: %s", w.Body)
	}
}

func TestDevOverridesNeedFeedEnv(t *testing.T) {
	old := ReleaseBuild
	defer func() { ReleaseBuild = old }()
	ReleaseBuild = ""
	t.Setenv("MOGUGI_UPDATE_FEED", "")
	t.Setenv("MOGUGI_UPDATE_PUBKEY", "abcd")
	feed, pub, hosts, dev := updateEndpoints()
	if feed != defaultFeedURL || pub != update.PublicKeyHex || hosts != nil || dev {
		t.Fatalf("pubkey alone applied: %s %s %v %v", feed, pub, hosts, dev)
	}
	t.Setenv("MOGUGI_UPDATE_FEED", "http://127.0.0.1:9999/update.json")
	feed, pub, hosts, dev = updateEndpoints()
	if feed != "http://127.0.0.1:9999/update.json" || pub != "abcd" || !slices.Equal(hosts, []string{"cdn.moguforge.com", "cdn.elden-mogu.com", "127.0.0.1"}) || !dev {
		t.Fatalf("overrides: %s %s %v %v", feed, pub, hosts, dev)
	}
	ReleaseBuild = "1"
	feed, pub, hosts, dev = updateEndpoints()
	if feed != defaultFeedURL || pub != update.PublicKeyHex || hosts != nil || dev {
		t.Fatalf("release build honoured dev env: %s %s %v %v", feed, pub, hosts, dev)
	}
}

func TestAppConfigAutoCheckUpdateDefaultTrue(t *testing.T) {
	c, _ := parseAppConfig("port = 8031\n")
	if !c.AutoCheckUpdate {
		t.Fatal("missing key should default to true")
	}
	c.AutoCheckUpdate = false
	back, msg := parseAppConfig(renderAppConfig(c))
	if msg != "" || back.AutoCheckUpdate {
		t.Fatalf("round trip kept true (msg %q)", msg)
	}
}

func TestUpdaterLoopPicksUpSwitchOn(t *testing.T) {
	body := []byte("exe-bytes")
	u := newUpdFixture(t, body, body, nil).updater()
	u.firstDelay, u.tick, u.interval = time.Millisecond, 5*time.Millisecond, time.Hour
	var on atomic.Bool
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go u.Loop(ctx, on.Load)
	time.Sleep(60 * time.Millisecond)
	if u.Status().CheckedAt != 0 {
		t.Fatal("checked while off")
	}
	on.Store(true)
	if st := waitState(u, UpdateAvailable); st.State != UpdateAvailable {
		t.Fatalf("switch-on not noticed: %+v", st)
	}
}

func TestUpdaterLoopRespectsInterval(t *testing.T) {
	body := []byte("exe-bytes")
	fx := newUpdFixture(t, body, body, nil)
	var hits atomic.Int32
	inner := fx.srv.Config.Handler
	fx.srv.Config.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "update.json") {
			hits.Add(1)
		}
		inner.ServeHTTP(w, r)
	})
	u := fx.updater()
	u.firstDelay, u.tick, u.interval = time.Millisecond, 5*time.Millisecond, time.Hour
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go u.Loop(ctx, func() bool { return true })
	time.Sleep(150 * time.Millisecond)
	if n := hits.Load(); n != 1 {
		t.Fatalf("feed hits = %d, want 1", n)
	}
}

func TestUpdaterDownloadStall(t *testing.T) {
	body := []byte("0123456789abcdef")
	fx := newUpdFixture(t, body, body, nil)
	fx.exeFn = func(w http.ResponseWriter) { // steady, slower in total than the stall limit
		for i := range body {
			w.Write(body[i : i+1])
			w.(http.Flusher).Flush()
			time.Sleep(15 * time.Millisecond)
		}
	}
	u := fx.updater()
	u.stallTimeout = 100 * time.Millisecond
	u.Check(context.Background())
	if st := u.Start(context.Background()); st.State != UpdateReady {
		t.Fatalf("slow steady body: %+v", st)
	}

	fx2 := newUpdFixture(t, body, body, nil)
	release := make(chan struct{})
	defer close(release)
	fx2.exeFn = func(w http.ResponseWriter) {
		w.Write(body[:4])
		w.(http.Flusher).Flush()
		<-release
	}
	u2 := fx2.updater()
	u2.stallTimeout = 50 * time.Millisecond
	u2.Check(context.Background())
	if st := u2.Start(context.Background()); st.State != UpdateError {
		t.Fatalf("stalled body: %+v", st)
	}
}

func TestUpdaterManualCheckErrorKeepsOffer(t *testing.T) {
	body := []byte("exe-bytes")
	fx := newUpdFixture(t, body, body, nil)
	u := fx.updater()
	if st := u.Check(context.Background()); st.State != UpdateAvailable {
		t.Fatalf("setup: %+v", st)
	}
	u.feedURL = fx.srv.URL + "/missing.json"
	st := u.Check(context.Background())
	if st.State != UpdateAvailable || st.Available == nil || st.Error == "" {
		t.Fatalf("offer lost or error missing: %+v", st)
	}
	u.mu.Lock()
	u.plan, u.available, u.state = update.Plan{}, nil, UpdateIdle
	u.mu.Unlock()
	if st := u.Check(context.Background()); st.State != UpdateError {
		t.Fatalf("no offer should still error: %+v", st)
	}
}

func TestUpdateApiPostRejectsForeignHost(t *testing.T) {
	h := updateHandler((*Updater).Check)
	for host, want := range map[string]int{
		"127.0.0.1:8080": http.StatusOK, "localhost:80": http.StatusOK, "[::1]:9": http.StatusOK,
		"127.0.0.1": http.StatusOK, "evil.example.com": http.StatusForbidden, "evil.example.com:8080": http.StatusForbidden,
	} {
		r := httptest.NewRequest(http.MethodPost, "/api/update/check", nil)
		r.RemoteAddr, r.Host = "127.0.0.1:5555", host
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		h(w, r)
		if w.Code != want {
			t.Errorf("host %q: code %d, want %d", host, w.Code, want)
		}
	}
}

// The desktop window reaches the mux through Wails' in-process asset handler,
// which sets RemoteAddr 192.0.2.1 and Host wails.localhost.
func TestUpdateApiPostAcceptsDesktopWindow(t *testing.T) {
	h := updateHandler((*Updater).Check)
	r := httptest.NewRequest(http.MethodPost, "http://wails.localhost/api/update/check", nil)
	r.RemoteAddr = "192.0.2.1:1234"
	r.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	h(w, r)
	if w.Code != http.StatusForbidden {
		t.Fatalf("untagged webview request: code %d, want 403", w.Code)
	}
	w = httptest.NewRecorder()
	h(w, MarkDesktopRequest(r))
	if w.Code != http.StatusOK {
		t.Fatalf("desktop window request: code %d, want 200", w.Code)
	}
}

func TestUpdaterTruncatedDataFileIsOffered(t *testing.T) {
	body := []byte("exe-bytes")
	fx := newUpdFixture(t, body, body, nil)
	icons := []byte("icons-data")
	files := []update.File{{Name: "icons.sqlite", URL: fx.srv.URL + "/f/icons.sqlite", Size: int64(len(icons)), SHA256: sum(icons)}}
	m, _ := json.Marshal(update.Manifest{Schema: 1, Source: "tw-v1", BuildVersion: 1, Files: files})
	os.WriteFile(filepath.Join(fx.gameDir, "manifest.json"), m, 0o644)
	os.WriteFile(filepath.Join(fx.gameDir, "icons.sqlite"), icons[:3], 0o644) // truncated
	pub, priv, _ := ed25519.GenerateKey(nil)
	payload, _ := json.Marshal(update.Feed{Schema: 1, Data: &update.DataRelease{Source: "tw-v1", BuildVersion: 1, Files: files}})
	fx.feed, fx.pubHex = signFeed(priv, payload), hex.EncodeToString(pub)
	u := fx.updater()
	if st := u.Check(context.Background()); st.State != UpdateAvailable || st.Available.Data == nil {
		t.Fatalf("truncated file not offered: %+v", st)
	}
	os.WriteFile(filepath.Join(fx.gameDir, "icons.sqlite"), icons, 0o644)
	if st := u.Check(context.Background()); st.State != UpdateIdle {
		t.Fatalf("intact file offered: %+v", st)
	}
}

func TestUpdaterDevDirsCheckButNeverApply(t *testing.T) {
	for _, env := range []string{"MOGUGI_DATA_DIR", "MOGUGI_GAMEDATA_DIR"} {
		t.Run(env, func(t *testing.T) {
			body := []byte("exe-bytes")
			fx := newUpdFixture(t, body, body, nil)
			t.Setenv(env, t.TempDir())
			called := false
			old := ApplyHook
			ApplyHook = func(update.Plan, string) error { called = true; return nil }
			defer func() { ApplyHook = old }()
			u := fx.updater()
			if st := u.Check(context.Background()); st.State != UpdateAvailable {
				t.Fatalf("check: %+v", st)
			}
			st := u.Start(context.Background())
			if st.State != UpdateError || st.Error != "更新失敗：開發模式不套用更新" || called {
				t.Fatalf("apply: %+v called=%v", st, called)
			}
			if _, err := os.Stat(filepath.Join(fx.exeDir, UpdateWorkDirName)); err == nil {
				t.Fatal("staging dir created")
			}
		})
	}
}
