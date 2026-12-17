package app

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/irusan-fanclub/mogugi/lib/event"
	"github.com/irusan-fanclub/mogugi/lib/license"
)

// dropsReportURL is fixed on purpose: no config key or env var may redirect uploads.
const dropsReportURL = "https://mabinogi.elden-mogu.com/api/drops/report"

const (
	dropsQueueMax   = 2000
	dropsBatchMax   = 200
	dropsBodyMax    = 64 * 1024
	dropsTextMax    = 200 // UTF-16 units, like JS String.length
	dropsMaxAge     = 23 * time.Hour
	dropsDefaultGap = 30 * time.Second
	// dropsHeartbeat: with nothing queued, an empty batch this often still counts
	// the uploader on the site's contributor list (a 30-minute window).
	dropsHeartbeat      = 10 * time.Minute
	dropsBackoffMax     = 10 * time.Minute
	dropsRequestTimeout = 15 * time.Second
)

// dropsPatterns are the four 上廣 sentence shapes (dungeon, craft, box, gacha).
var dropsPatterns = []*regexp.Regexp{
	regexp.MustCompile(`^(\S+) 已從 (.+?) 那獲得了 (.+?) \. \(CHANNEL(\d+)\)$`),
	regexp.MustCompile(`^(\S+) 已成功製作 (.+?) \. \(CHANNEL(\d+)\)$`),
	regexp.MustCompile(`^(.+?)從箱子獲得(.+)道具\.$`),
	regexp.MustCompile(`^(.+?)獲得(.+)道具\.$`),
}

// dropsText returns the trimmed text when m is an uploadable 上廣.
func dropsText(m *event.EventGameMessage) (string, bool) {
	if m.Opcode != "526D" || m.Type != "2" {
		return "", false
	}
	t := strings.TrimSpace(m.Message)
	if t == "" || utf16Len(t) > dropsTextMax {
		return "", false
	}
	for _, re := range dropsPatterns {
		if re.MatchString(t) {
			return t, true
		}
	}
	return "", false
}

func utf16Len(s string) int {
	n := 0
	for _, r := range s {
		if r > 0xFFFF {
			n += 2
		} else {
			n++
		}
	}
	return n
}

type dropItem struct {
	seq    uint64
	server string
	at     int64 // unix ms
	text   string
}

type dropsWireItem struct {
	At   int64  `json:"at"`
	Text string `json:"text"`
}

type dropsWireBody struct {
	V         int             `json:"v"`
	Server    string          `json:"server"`
	ClientNow int64           `json:"clientNow"`
	Items     []dropsWireItem `json:"items"`
}

// dropsUploader queues matching 上廣 in memory and posts them in batches.
// While disabled no event is queued and no request is made.
type dropsUploader struct {
	url       string
	client    *http.Client
	now       func() time.Time
	code      func() (string, bool)
	server    func() string
	replaying func() bool

	enabled atomic.Bool
	wake    chan struct{}

	mu        sync.Mutex
	queue     []dropItem
	seq       uint64
	stopped   bool // 401/403: no more uploads until restart
	gap       time.Duration
	nextAt    time.Time
	backoff   time.Duration
	lastCount int
	lastAtMs  int64
	okAt      time.Time // last 200, data or heartbeat
}

func newDropsUploader() *dropsUploader {
	return &dropsUploader{
		url:    dropsReportURL,
		client: &http.Client{Timeout: dropsRequestTimeout},
		now:    time.Now,
		code:   license.Code,
		server: getCurrentGameServer,
		replaying: func() bool {
			pub := currentPub
			return pub != nil && pub.readOnly.Load()
		},
		wake: make(chan struct{}, 1),
		gap:  dropsDefaultGap,
	}
}

// currentDrops is set in live mode only; replay never creates one.
var currentDrops *dropsUploader

// SetEnabled turns uploading on or off; off drops the queue at once.
func (u *dropsUploader) SetEnabled(on bool) {
	u.enabled.Store(on)
	if !on {
		u.mu.Lock()
		u.queue = nil
		u.mu.Unlock()
	}
	select {
	case u.wake <- struct{}{}:
	default:
	}
}

// add queues one event; it is dropped when the server is unknown.
func (u *dropsUploader) add(m *event.EventGameMessage) {
	if !u.enabled.Load() {
		return
	}
	text, ok := dropsText(m)
	if !ok {
		return
	}
	srv := u.server()
	if srv == "" {
		return
	}
	at := m.AtMs
	if at == 0 {
		at = u.now().UnixMilli()
	}
	u.mu.Lock()
	defer u.mu.Unlock()
	if u.stopped {
		return
	}
	u.seq++
	u.queue = append(u.queue, dropItem{seq: u.seq, server: srv, at: at, text: text})
	if over := len(u.queue) - dropsQueueMax; over > 0 {
		u.queue = append([]dropItem(nil), u.queue[over:]...)
	}
}

// due reports how long until the next send attempt (ok=false: nothing to do).
func (u *dropsUploader) due() (time.Duration, bool) {
	if !u.enabled.Load() {
		return 0, false
	}
	u.mu.Lock()
	defer u.mu.Unlock()
	if u.stopped {
		return 0, false
	}
	at := u.nextAt
	if len(u.queue) == 0 {
		at = u.beatAtLocked()
	}
	d := at.Sub(u.now())
	if d < 0 {
		d = 0
	}
	return d, true
}

// beatAtLocked is when an empty heartbeat batch may go next. Caller holds u.mu.
func (u *dropsUploader) beatAtLocked() time.Time {
	if b := u.okAt.Add(dropsHeartbeat); b.After(u.nextAt) {
		return b
	}
	return u.nextAt
}

// takeBatch prunes stale items and returns the leading same-server run.
func (u *dropsUploader) takeBatch(now time.Time) (string, []dropItem) {
	cut := now.Add(-dropsMaxAge).UnixMilli()
	kept := u.queue[:0]
	for _, it := range u.queue {
		if it.at >= cut {
			kept = append(kept, it)
		}
	}
	u.queue = kept
	if len(u.queue) == 0 {
		return "", nil
	}
	srv := u.queue[0].server
	size := 128 + len(srv) // envelope
	n := 0
	for n < len(u.queue) && n < dropsBatchMax && u.queue[n].server == srv {
		b, _ := json.Marshal(dropsWireItem{At: u.queue[n].at, Text: u.queue[n].text})
		if size+len(b)+1 > dropsBodyMax {
			break
		}
		size += len(b) + 1
		n++
	}
	return srv, append([]dropItem(nil), u.queue[:n]...)
}

// trySend posts one batch when the gap has passed.
func (u *dropsUploader) trySend(ctx context.Context) {
	if !u.enabled.Load() {
		return
	}
	now := u.now()
	u.mu.Lock()
	if u.stopped || now.Before(u.nextAt) || (len(u.queue) == 0 && now.Before(u.beatAtLocked())) {
		u.mu.Unlock()
		return
	}
	code, ok := u.code()
	if !ok {
		u.nextAt = now.Add(u.gap) // re-check later instead of spinning
		u.mu.Unlock()
		return
	}
	srv, batch := u.takeBatch(now)
	u.mu.Unlock()
	if len(batch) == 0 {
		// Heartbeat: only live and on a known server, like a real upload.
		if srv = u.server(); srv == "" || (u.replaying != nil && u.replaying()) {
			u.mu.Lock()
			u.nextAt = now.Add(u.gap)
			u.mu.Unlock()
			return
		}
	}

	body := dropsWireBody{V: 1, Server: srv, ClientNow: u.now().UnixMilli(), Items: make([]dropsWireItem, len(batch))}
	for i, it := range batch {
		body.Items[i] = dropsWireItem{At: it.at, Text: it.text}
	}
	b, _ := json.Marshal(body)
	status, resp, err := u.post(ctx, code, b)

	u.mu.Lock()
	defer u.mu.Unlock()
	now = u.now()
	var last uint64
	if len(batch) > 0 {
		last = batch[len(batch)-1].seq
	}
	switch {
	case err != nil || status >= 500:
		if err != nil {
			logger.Println("drops: upload failed:", err)
		}
		if u.backoff == 0 {
			u.backoff = dropsDefaultGap
		} else if u.backoff *= 2; u.backoff > dropsBackoffMax {
			u.backoff = dropsBackoffMax
		}
		u.nextAt = now.Add(u.backoff)
	case status == http.StatusOK:
		u.removeThrough(last)
		if resp.NextAfterSec > 0 {
			u.gap = time.Duration(resp.NextAfterSec) * time.Second
		}
		u.backoff = 0
		u.nextAt = now.Add(u.gap)
		u.okAt = now
		if len(batch) > 0 { // a heartbeat is not an upload the chat tab reports
			u.lastCount, u.lastAtMs = len(batch), now.UnixMilli()
		}
	case status == http.StatusUnauthorized || status == http.StatusForbidden:
		logger.Printf("drops: upload stopped until restart (%d %s)", status, resp.Error)
		u.stopped, u.queue = true, nil
	case status == http.StatusTooManyRequests:
		u.nextAt = now.Add(u.gap)
	default:
		logger.Printf("drops: batch rejected (%d %s), dropped %d items", status, resp.Error, len(batch))
		u.removeThrough(last)
		u.backoff = 0
		u.nextAt = now.Add(u.gap)
	}
}

// removeThrough drops every queued item up to seq (the sent batch was the head).
func (u *dropsUploader) removeThrough(seq uint64) {
	i := 0
	for i < len(u.queue) && u.queue[i].seq <= seq {
		i++
	}
	u.queue = append([]dropItem(nil), u.queue[i:]...)
}

type dropsResponse struct {
	Accepted     int    `json:"accepted"`
	Dropped      int    `json:"dropped"`
	NextAfterSec int    `json:"nextAfterSec"`
	Error        string `json:"error"`
}

func (u *dropsUploader) post(ctx context.Context, code string, body []byte) (int, dropsResponse, error) {
	var r dropsResponse
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, u.url, bytes.NewReader(body))
	if err != nil {
		return 0, r, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", code)
	res, err := u.client.Do(req)
	if err != nil {
		return 0, r, err
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(res.Body, 16*1024))
	_ = json.Unmarshal(b, &r)
	return res.StatusCode, r, nil
}

// dropsStatus is what the chat tab shows: the switch and the last success.
type dropsStatus struct {
	Enabled   bool  `json:"enabled"`
	LastCount int   `json:"lastCount"`
	LastAtMs  int64 `json:"lastAtMs"`
	// State says whether uploads can happen now: off, on, replay, rejected, noLicense, noServer.
	State string `json:"state"`
}

// stateLocked explains why an enabled uploader may still send nothing. Caller holds u.mu.
func (u *dropsUploader) stateLocked() string {
	switch {
	case !u.enabled.Load():
		return "off"
	case u.replaying != nil && u.replaying():
		return "replay"
	case u.stopped:
		return "rejected"
	}
	if _, ok := u.code(); !ok {
		return "noLicense"
	}
	if u.server() == "" {
		return "noServer"
	}
	return "on"
}

func (u *dropsUploader) status() dropsStatus {
	u.mu.Lock()
	defer u.mu.Unlock()
	return dropsStatus{Enabled: u.enabled.Load(), LastCount: u.lastCount, LastAtMs: u.lastAtMs, State: u.stateLocked()}
}

// run feeds live game messages into the queue and sends on schedule.
// Read-only (replay) sources are skipped by the subscription itself.
func (u *dropsUploader) run(ctx context.Context, pub *eventPublisher) {
	ch := make(chan []event.IEvent, 100)
	pub.addClientFiltered(ctx, ch, true, func(e event.IEvent) bool {
		return u.enabled.Load() && e.GetEventId() == event.EventIdGameMessage
	})
	timer := time.NewTimer(time.Hour)
	defer timer.Stop()
	for {
		if d, ok := u.due(); ok {
			resetTimer(timer, d)
		} else {
			resetTimer(timer, time.Hour)
		}
		select {
		case <-ctx.Done():
			return
		case batch := <-ch:
			for _, e := range batch {
				if m, ok := e.(*event.EventGameMessage); ok {
					u.add(m)
				}
			}
		case <-u.wake:
		case <-timer.C:
			u.trySend(ctx)
		}
	}
}

func resetTimer(t *time.Timer, d time.Duration) {
	if !t.Stop() {
		select {
		case <-t.C:
		default:
		}
	}
	t.Reset(d)
}

// httpHandlerDrops serves GET (status) and PUT {"enabled":bool} (save + apply).
func httpHandlerDrops(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
	case http.MethodPut:
		var body struct {
			Enabled *bool `json:"enabled"`
		}
		b, err := io.ReadAll(io.LimitReader(r.Body, 4*1024))
		if err != nil || json.Unmarshal(b, &body) != nil || body.Enabled == nil {
			writeConfigError(w, http.StatusBadRequest, "設定內容不完整")
			return
		}
		appCfgMu.Lock()
		c := appCfg
		c.ContributeDrops = *body.Enabled
		if err := saveAppConfig(appConfigPath(), c); err != nil {
			appCfgMu.Unlock()
			writeConfigError(w, http.StatusInternalServerError, "寫入設定檔失敗："+err.Error())
			return
		}
		appCfg, appCfgLoadError = c, ""
		broadcastConfigChanged(c)
		appCfgMu.Unlock()
		if u := currentDrops; u != nil {
			u.SetEnabled(c.ContributeDrops)
		}
	default:
		writeConfigError(w, http.StatusMethodNotAllowed, "不支援的請求方法")
		return
	}
	writeLicenseJSON(w, http.StatusOK, currentDropsStatus())
}

func currentDropsStatus() dropsStatus {
	if u := currentDrops; u != nil {
		return u.status()
	}
	appCfgMu.Lock()
	defer appCfgMu.Unlock()
	// No uploader: this process only replays files.
	st := dropsStatus{Enabled: appCfg.ContributeDrops, State: "off"}
	if st.Enabled {
		st.State = "replay"
	}
	return st
}
