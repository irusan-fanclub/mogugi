package app

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/irusan-fanclub/mogugi/lib/update"
)

// ReleaseBuild is set to "1" by release.ps1 via ldflags; other builds only
// update when MOGUGI_UPDATE_FEED is set.
var ReleaseBuild = ""

// ApplyHook is set by the desktop shell. When nil, Start stops at "ready".
var ApplyHook func(plan update.Plan, stagingDir string) error

const (
	defaultFeedURL  = "https://cdn.elden-mogu.com/mogugi/update.json"
	feedReadLimit   = 64<<10 + 1
	feedTimeout     = 30 * time.Second
	downloadTimeout = 5 * time.Minute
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
	firstDelay, interval              time.Duration

	mu        sync.Mutex
	state     UpdateState
	plan      update.Plan
	available *UpdateAvailableInfo
	progress  UpdateProgress
	errMsg    string
	checkedAt int64
}

func newUpdater(feedURL, version, exeDir, gameDataDir string, client *http.Client) *Updater {
	if client == nil {
		client = &http.Client{}
	}
	return &Updater{
		feedURL: feedURL, version: version, exeDir: exeDir, gameDir: gameDataDir, client: client,
		pubHex: update.PublicKeyHex, enabled: ReleaseBuild == "1" || os.Getenv("MOGUGI_UPDATE_FEED") != "",
		firstDelay: 10 * time.Second, interval: 6 * time.Hour, state: UpdateIdle,
	}
}

// updateEndpoints applies the dev overrides; they only take effect when
// MOGUGI_UPDATE_FEED is set. nil hosts means the default CDN host.
func updateEndpoints() (feedURL, pubHex string, hosts []string) {
	feedURL, pubHex = defaultFeedURL, update.PublicKeyHex
	env := os.Getenv("MOGUGI_UPDATE_FEED")
	if env == "" {
		return
	}
	u, err := url.Parse(env)
	if err != nil || u.Hostname() == "" {
		return
	}
	feedURL = env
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

// newDefaultUpdater builds the production updater next to the running exe.
func newDefaultUpdater() *Updater {
	feed, pub, hosts := updateEndpoints()
	exe, _ := os.Executable()
	allowed := hosts
	if allowed == nil {
		allowed = []string{"cdn.elden-mogu.com"}
	}
	client := &http.Client{
		Transport: uaTransport{ua: "mogugi/" + Version},
		CheckRedirect: func(r *http.Request, _ []*http.Request) error {
			for _, h := range allowed {
				if r.URL.Hostname() == h {
					return nil
				}
			}
			return errors.New("redirect to a foreign host")
		},
	}
	u := newUpdater(feed, Version, filepath.Dir(exe), GameDataDir(), client)
	u.pubHex, u.hosts = pub, hosts
	return u
}

// updaterInst is nil in replay mode, which never updates.
var updaterInst *Updater

func (u *Updater) statusLocked() UpdateStatus {
	st := UpdateStatus{State: u.state, Available: u.available, Progress: u.progress, Error: u.errMsg, CheckedAt: u.checkedAt}
	st.Current.App = u.version
	if m, err := update.ReadManifest(u.gameDir); err == nil {
		st.Current.DataSource, st.Current.DataBuild = m.Source, m.BuildVersion
	}
	if !u.enabled {
		st.State = UpdateDisabled
	}
	return st
}

func (u *Updater) Status() UpdateStatus {
	if u == nil {
		return UpdateStatus{State: UpdateDisabled, Current: UpdateCurrent{App: Version}}
	}
	u.mu.Lock()
	defer u.mu.Unlock()
	return u.statusLocked()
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
		defer u.mu.Unlock()
		return u.statusLocked()
	}
	prev := u.state
	u.state = UpdateChecking
	u.mu.Unlock()

	plan, err := u.fetchPlan(ctx)

	u.mu.Lock()
	defer u.mu.Unlock()
	u.checkedAt = time.Now().Unix()
	if err != nil {
		logger.Println("update check failed:", err)
		if manual {
			u.state, u.errMsg = UpdateError, "檢查更新失敗"
		} else {
			u.state = prev
		}
		return u.statusLocked()
	}
	u.errMsg, u.progress, u.plan = "", UpdateProgress{}, plan
	if plan.Empty() {
		u.state, u.available = UpdateIdle, nil
		return u.statusLocked()
	}
	u.state = UpdateAvailable
	u.available = &UpdateAvailableInfo{}
	if plan.App != nil {
		u.available.App = &UpdateAppInfo{Version: plan.App.Version, Notes: plan.App.Notes}
	}
	if len(plan.Data) > 0 {
		u.available.Data = &UpdateDataInfo{Source: plan.DataSource}
	}
	return u.statusLocked()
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
	local, lerr := update.ReadManifest(u.gameDir)
	return update.Decide(feed, u.version, local, lerr), nil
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

	staging := filepath.Join(u.exeDir, "update", "staging")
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
	ctx, cancel := context.WithTimeout(ctx, downloadTimeout)
	defer cancel()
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
	n, err := io.Copy(io.MultiWriter(out, h, u.counter()), io.LimitReader(resp.Body, f.Size+1))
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

type progressWriter struct{ u *Updater }

func (u *Updater) counter() io.Writer { return progressWriter{u} }

func (w progressWriter) Write(p []byte) (int, error) {
	w.u.mu.Lock()
	w.u.progress.Done += int64(len(p))
	w.u.mu.Unlock()
	return len(p), nil
}

// Loop checks after a short delay, then periodically while enabled() is true.
func (u *Updater) Loop(ctx context.Context, enabled func() bool) {
	if u == nil || u.version == "dev" {
		return
	}
	t := time.NewTimer(u.firstDelay)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
		if u.enabled && enabled() {
			u.check(ctx, false)
		}
		t.Reset(u.interval)
	}
}

func isLoopbackRequest(r *http.Request) bool {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return false
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

// updateHandler serves one /api/update route; POST routes need a loopback caller.
func updateHandler(post func(*Updater, context.Context) UpdateStatus) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var st UpdateStatus
		switch {
		case post == nil && r.Method == http.MethodGet:
			st = updaterInst.Status()
		case post != nil && r.Method == http.MethodPost:
			if !isLoopbackRequest(r) {
				http.Error(w, "forbidden", http.StatusForbidden)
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
