package app

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/irusan-fanclub/mogugi/lib/update"
)

// ReleaseBuild is set to "1" by release.ps1 via ldflags; other builds only
// update when MOGUGI_UPDATE_FEED is set.
var ReleaseBuild = ""

// ApplyHook is set by the desktop shell. When nil, Start stops at "ready".
var ApplyHook func(plan update.Plan, stagingDir string) error

// UpdateWorkDirName is the scratch dir next to the exe; only it is ever cleaned.
const UpdateWorkDirName = ".mogugi-update"

const (
	defaultFeedURL = "https://cdn.elden-mogu.com/mogugi/update.json"
	feedReadLimit  = 64<<10 + 1
	feedTimeout    = 30 * time.Second
	stallLimit     = 60 * time.Second
)

type UpdateState string

const (
	UpdateIdle        UpdateState = "idle"
	UpdateChecking    UpdateState = "checking"
	UpdateAvailable   UpdateState = "available"
	UpdateDownloading UpdateState = "downloading"
	UpdateReady       UpdateState = "ready"
	UpdateApplying    UpdateState = "applying"
	UpdateError       UpdateState = "error"
	UpdateDisabled    UpdateState = "disabled"
)

type UpdateCurrent struct {
	App        string `json:"app"`
	DataSource string `json:"dataSource"`
	DataBuild  int    `json:"dataBuild"`
}

type UpdateAppInfo struct {
	Version string `json:"version"`
	Notes   string `json:"notes"`
}

type UpdateDataInfo struct {
	Source string `json:"source"`
}

type UpdateAvailableInfo struct {
	App  *UpdateAppInfo  `json:"app,omitempty"`
	Data *UpdateDataInfo `json:"data,omitempty"`
}

type UpdateProgress struct {
	Done  int64 `json:"done"`
	Total int64 `json:"total"`
}

type UpdateStatus struct {
	State     UpdateState          `json:"state"`
	Current   UpdateCurrent        `json:"current"`
	Available *UpdateAvailableInfo `json:"available"`
	Progress  UpdateProgress       `json:"progress"`
	Error     string               `json:"error"`
	CheckedAt int64                `json:"checkedAt"`
}

// Updater checks the signed feed and stages verified downloads.
type Updater struct {
	feedURL, version, exeDir, gameDir string
	client                            *http.Client
	pubHex                            string
	hosts                             []string
	enabled                           bool
	firstDelay, tick, interval        time.Duration
	stallTimeout                      time.Duration

	mu        sync.Mutex
	state     UpdateState
	plan      update.Plan
	available *UpdateAvailableInfo
	progress  UpdateProgress
	errMsg    string
	checkedAt int64
}

func isDev() bool { _, _, _, dev := updateEndpoints(); return dev }

func newUpdater(feedURL, version, exeDir, gameDataDir string, client *http.Client) *Updater {
	if client == nil {
		client = &http.Client{}
	}
	return &Updater{
		feedURL: feedURL, version: version, exeDir: exeDir, gameDir: gameDataDir, client: client,
		pubHex: update.PublicKeyHex, enabled: ReleaseBuild == "1" || isDev(),
		firstDelay: 10 * time.Second, tick: time.Minute, interval: 6 * time.Hour, stallTimeout: stallLimit, state: UpdateIdle,
	}
}

// updateEndpoints applies the dev overrides; they only take effect when
// MOGUGI_UPDATE_FEED is valid, never in release builds. nil hosts means the default CDN host.
func updateEndpoints() (feedURL, pubHex string, hosts []string, dev bool) {
	feedURL, pubHex = defaultFeedURL, update.PublicKeyHex
	env := os.Getenv("MOGUGI_UPDATE_FEED")
	if ReleaseBuild == "1" || env == "" {
		return
	}
	u, err := url.Parse(env)
	if err != nil || u.Hostname() == "" {
		return
	}
	feedURL, dev = env, true
	hosts = []string{"cdn.elden-mogu.com", u.Hostname()}
	if k := os.Getenv("MOGUGI_UPDATE_PUBKEY"); k != "" {
		pubHex = k
	}
	return
}

type uaTransport struct{ ua string }

func (t uaTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	r = r.Clone(r.Context())
	r.Header.Set("User-Agent", t.ua)
	return http.DefaultTransport.RoundTrip(r)
}

func newUpdateClient(allowed []string) *http.Client {
	return &http.Client{Transport: uaTransport{ua: "mogugi/" + Version}, CheckRedirect: redirectPolicy(allowed)}
}

// redirectPolicy follows at most 10 redirects, only to allowed hosts, over
// https (plain http only for loopback).
func redirectPolicy(allowed []string) func(*http.Request, []*http.Request) error {
	return func(r *http.Request, via []*http.Request) error {
		if len(via) >= 10 {
			return errors.New("too many redirects")
		}
		host := r.URL.Hostname()
		for _, h := range allowed {
			if strings.EqualFold(host, h) {
				if r.URL.Scheme == "https" || (r.URL.Scheme == "http" && isLoopbackHost(host)) {
					return nil
				}
				break
			}
		}
		return errors.New("redirect to a disallowed target")
	}
}

// newDefaultUpdater builds the production updater next to the running exe.
func newDefaultUpdater() *Updater {
	feed, pub, hosts, _ := updateEndpoints()
	exe, _ := os.Executable()
	allowed := hosts
	if allowed == nil {
		allowed = []string{"cdn.elden-mogu.com"}
	}
	client := newUpdateClient(allowed)
	u := newUpdater(feed, Version, filepath.Dir(exe), GameDataDir(), client)
	u.pubHex, u.hosts = pub, hosts
	return u
}

// updaterInst is nil in replay mode, which never updates.
var updaterInst *Updater

// snapshotLocked copies the state; the manifest is added by withCurrent
// after the lock is released.
func (u *Updater) snapshotLocked() UpdateStatus {
	st := UpdateStatus{State: u.state, Available: u.available, Progress: u.progress, Error: u.errMsg, CheckedAt: u.checkedAt}
	st.Current.App = u.version
	if !u.enabled {
		st.State = UpdateDisabled
	}
	return st
}

func (u *Updater) withCurrent(st UpdateStatus) UpdateStatus {
	if m, err := update.ReadManifest(u.gameDir); err == nil {
		st.Current.DataSource, st.Current.DataBuild = m.Source, m.BuildVersion
	}
	return st
}

func (u *Updater) Status() UpdateStatus {
	if u == nil {
		return UpdateStatus{State: UpdateDisabled, Current: UpdateCurrent{App: Version}}
	}
	u.mu.Lock()
	st := u.snapshotLocked()
	u.mu.Unlock()
	return u.withCurrent(st)
}

func (u *Updater) busy() bool {
	return u.state == UpdateChecking || u.state == UpdateDownloading || u.state == UpdateApplying
}

// Check fetches the feed; a failure becomes the error state.
func (u *Updater) Check(ctx context.Context) UpdateStatus { return u.check(ctx, true) }

func (u *Updater) check(ctx context.Context, manual bool) UpdateStatus {
	if u == nil || !u.enabled {
		return u.Status()
	}
	u.mu.Lock()
	if u.busy() {
		u.mu.Unlock()
		return u.Status()
	}
	prev := u.state
	u.state = UpdateChecking
	u.mu.Unlock()

	plan, err := u.fetchPlan(ctx)

	u.mu.Lock()
	u.applyCheck(plan, err, manual, prev)
	u.mu.Unlock()
	return u.Status()
}

func (u *Updater) applyCheck(plan update.Plan, err error, manual bool, prev UpdateState) {
	u.checkedAt = time.Now().Unix()
	if err != nil {
		logger.Println("update check failed:", err)
		switch {
		case manual && !u.plan.Empty():
			u.state, u.errMsg = UpdateAvailable, "檢查更新失敗"
		case manual:
			u.state, u.errMsg = UpdateError, "檢查更新失敗"
		default:
			u.state = prev
		}
		return
	}
	u.errMsg, u.progress, u.plan = "", UpdateProgress{}, plan
	if plan.Empty() {
		u.state, u.available = UpdateIdle, nil
		return
	}
	u.state = UpdateAvailable
	u.available = &UpdateAvailableInfo{}
	if plan.App != nil {
		u.available.App = &UpdateAppInfo{Version: plan.App.Version, Notes: plan.App.Notes}
	}
	if len(plan.Data) > 0 {
		u.available.Data = &UpdateDataInfo{Source: plan.DataSource}
	}
}

func (u *Updater) fetchPlan(ctx context.Context) (update.Plan, error) {
	ctx, cancel := context.WithTimeout(ctx, feedTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.feedURL, nil)
	if err != nil {
		return update.Plan{}, err
	}
	req.Header.Set("User-Agent", "mogugi/"+u.version)
	resp, err := u.client.Do(req)
	if err != nil {
		return update.Plan{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return update.Plan{}, fmt.Errorf("feed: http %d", resp.StatusCode)
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, feedReadLimit))
	if err != nil {
		return update.Plan{}, err
	}
	if len(raw) >= feedReadLimit {
		return update.Plan{}, errors.New("feed: too large")
	}
	feed, _, err := update.ParseSigned(raw, u.pubHex, u.hosts)
	if err != nil {
		return update.Plan{}, err
	}
	local, lerr := update.ReadVerifiedManifest(u.gameDir)
	return update.Decide(feed, u.version, local, lerr), nil
}

// devDirsSet reports a dev setup (relocated data or gamedata dir): check only, never apply.
func devDirsSet() bool {
	return strings.TrimSpace(os.Getenv("MOGUGI_DATA_DIR")) != "" || strings.TrimSpace(os.Getenv("MOGUGI_GAMEDATA_DIR")) != ""
}

// begin moves to downloading; ok is false when there is nothing to start.
func (u *Updater) begin() bool {
	if u == nil || !u.enabled {
		return false
	}
	u.mu.Lock()
	defer u.mu.Unlock()
	if u.busy() || u.plan.Empty() {
		return false
	}
	if devDirsSet() {
		u.state, u.errMsg = UpdateError, "更新失敗：開發模式不套用更新"
		return false
	}
	u.state, u.errMsg, u.progress = UpdateDownloading, "", UpdateProgress{}
	if u.plan.App != nil {
		for _, f := range u.plan.App.Files {
			u.progress.Total += f.Size
		}
	}
	for _, f := range u.plan.Data {
		u.progress.Total += f.Size
	}
	return true
}

// Start downloads, verifies and hands the staged files to ApplyHook.
func (u *Updater) Start(ctx context.Context) UpdateStatus {
	if u.begin() {
		u.run(ctx)
	}
	return u.Status()
}

// StartAsync is Start in the background; the state is already downloading on return.
func (u *Updater) StartAsync(ctx context.Context) UpdateStatus {
	if u.begin() {
		go u.run(ctx)
	}
	return u.Status()
}

func (u *Updater) fail(msg string) {
	u.mu.Lock()
	defer u.mu.Unlock()
	u.state, u.errMsg = UpdateError, "更新失敗："+msg
}

func (u *Updater) run(ctx context.Context) {
	u.mu.Lock()
	plan := u.plan
	u.mu.Unlock()

	staging := filepath.Join(u.exeDir, UpdateWorkDirName, "staging")
	os.RemoveAll(staging)
	if err := os.MkdirAll(staging, 0o755); err != nil {
		logger.Println("update staging:", err)
		u.fail("無法寫入 mogugi 資料夾")
		return
	}
	var files []update.File
	if plan.App != nil {
		files = append(files, plan.App.Files...)
	}
	files = append(files, plan.Data...)
	for _, f := range files {
		if err := u.download(ctx, f, staging); err != nil {
			logger.Println("update download:", f.Name, err)
			os.Remove(filepath.Join(staging, f.Name+".part"))
			os.Remove(filepath.Join(staging, f.Name))
			if errors.Is(err, errVerify) {
				u.fail("下載的檔案驗證失敗")
			} else {
				u.fail("下載失敗")
			}
			return
		}
	}

	if ApplyHook == nil {
		u.mu.Lock()
		u.state, u.errMsg = UpdateReady, "更新失敗：此模式不支援自動更新"
		u.mu.Unlock()
		return
	}
	u.mu.Lock()
	u.state = UpdateApplying
	u.mu.Unlock()
	if err := ApplyHook(plan, staging); err != nil {
		u.fail(err.Error())
	}
}

var errVerify = errors.New("verification failed")

func (u *Updater) download(ctx context.Context, f update.File, staging string) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	stall := time.AfterFunc(u.stallTimeout, cancel)
	defer stall.Stop()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, f.URL, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "mogugi/"+u.version)
	resp, err := u.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("http %d", resp.StatusCode)
	}
	part := filepath.Join(staging, f.Name+".part")
	out, err := os.Create(part)
	if err != nil {
		return err
	}
	h := sha256.New()
	n, err := io.Copy(io.MultiWriter(out, h, u.counter()), io.LimitReader(stallReader{resp.Body, stall, u.stallTimeout}, f.Size+1))
	if cerr := out.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		return err
	}
	if n != f.Size || hex.EncodeToString(h.Sum(nil)) != f.SHA256 {
		return errVerify
	}
	return os.Rename(part, filepath.Join(staging, f.Name))
}

// stallReader re-arms the stall timer whenever bytes arrive.
type stallReader struct {
	io.Reader
	t *time.Timer
	d time.Duration
}

func (r stallReader) Read(p []byte) (int, error) {
	n, err := r.Reader.Read(p)
	if n > 0 {
		r.t.Reset(r.d)
	}
	return n, err
}

type progressWriter struct{ u *Updater }

func (u *Updater) counter() io.Writer { return progressWriter{u} }

func (w progressWriter) Write(p []byte) (int, error) {
	w.u.mu.Lock()
	w.u.progress.Done += int64(len(p))
	w.u.mu.Unlock()
	return len(p), nil
}

// Loop waits firstDelay, then on every tick checks when enabled() is true and
// no check has happened yet or the last one is at least interval old.
func (u *Updater) Loop(ctx context.Context, enabled func() bool) {
	if u == nil || u.version == "dev" {
		return
	}
	t := time.NewTimer(u.firstDelay)
	defer t.Stop()
	var last time.Time
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
		if u.enabled && enabled() && (last.IsZero() || time.Since(last) >= u.interval) {
			u.check(ctx, false)
			last = time.Now()
		}
		t.Reset(u.tick)
	}
}

func isLoopbackHost(h string) bool {
	ip := net.ParseIP(h)
	return strings.EqualFold(h, "localhost") || (ip != nil && ip.IsLoopback())
}

// loopbackHostHeader rejects DNS-rebinding requests: the Host must be a loopback name.
func loopbackHostHeader(h string) bool {
	if host, _, err := net.SplitHostPort(h); err == nil {
		h = host
	}
	return isLoopbackHost(strings.Trim(h, "[]"))
}

type desktopOriginKey struct{}

// MarkDesktopRequest tags a request from the Wails asset handler: it comes from
// the in-process WebView, never a socket, so the loopback checks don't apply.
func MarkDesktopRequest(r *http.Request) *http.Request {
	return r.WithContext(context.WithValue(r.Context(), desktopOriginKey{}, true))
}

func fromDesktopWindow(r *http.Request) bool {
	v, _ := r.Context().Value(desktopOriginKey{}).(bool)
	return v
}

func isLoopbackRequest(r *http.Request) bool {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return false
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

// isLocalCaller reports the desktop window, or a loopback socket with a loopback Host.
func isLocalCaller(r *http.Request) bool {
	return fromDesktopWindow(r) || (isLoopbackRequest(r) && loopbackHostHeader(r.Host))
}

// localOnly refuses callers other than loopback sockets and the desktop window,
// for routes that must not be readable over the LAN (chat).
func localOnly(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !fromDesktopWindow(r) && (!isLoopbackRequest(r) || !loopbackHostHeader(r.Host)) {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// updateHandler serves one /api/update route; POST routes need a loopback caller.
func updateHandler(post func(*Updater, context.Context) UpdateStatus) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var st UpdateStatus
		switch {
		case post == nil && r.Method == http.MethodGet:
			st = updaterInst.Status()
		case post != nil && r.Method == http.MethodPost:
			if !fromDesktopWindow(r) && (!isLoopbackRequest(r) || !loopbackHostHeader(r.Host)) {
				http.Error(w, "forbidden", http.StatusForbidden)
				return
			}
			// Blocks cross-site simple POSTs, which cannot set this type.
			if mt, _, err := mime.ParseMediaType(r.Header.Get("Content-Type")); err != nil || mt != "application/json" {
				http.Error(w, "content type must be application/json", http.StatusUnsupportedMediaType)
				return
			}
			st = post(updaterInst, r.Context())
		default:
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(st)
	}
}

func registerUpdateRoutes(mux *http.ServeMux) {
	mux.Handle("/api/update", requireLicense(updateHandler(nil)))
	mux.Handle("/api/update/check", requireLicense(updateHandler((*Updater).Check)))
	mux.Handle("/api/update/apply", requireLicense(updateHandler(func(u *Updater, _ context.Context) UpdateStatus {
		return u.StartAsync(context.Background())
	})))
}
