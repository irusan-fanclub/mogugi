package app

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/irusan-fanclub/mogugi/lib/event"
	"github.com/irusan-fanclub/mogugi/lib/pcaputil"
)

const testDropsCode = "MOGUGI-testcode_AbC-123"

var dropsSamples = []string{
	"凱一** 已從 格倫貝爾納 那獲得了 專用魔力賦予卷軸 - 斯奈塔 . (CHANNEL3)",
	"la** 已成功製作 靈魂解放者治癒魔杖 . (CHANNEL4)",
	"奶茶從箱子獲得專用魔力賦予卷軸 - 昏迷道具.",
	"矢代朋獲得索菲毛線編織假髮(男性用)道具.",
}

func notice(typ, text string) *event.EventGameMessage {
	return &event.EventGameMessage{Opcode: "526D", Type: typ, Message: text, AtMs: 1_796_635_878_431}
}

func TestDropsTextMatchesFourShapes(t *testing.T) {
	for _, s := range dropsSamples {
		got, ok := dropsText(notice("2", "  "+s+" "))
		if !ok || got != s {
			t.Errorf("%q: got %q ok=%v, want verbatim trimmed text", s, got, ok)
		}
	}
}

func TestDropsTextRejects(t *testing.T) {
	cases := []*event.EventGameMessage{
		{Opcode: "526C", Type: "<ALL_CHANNELS>/8", Message: dropsSamples[3]}, // duplicate copy
		notice("13", "某玩家 : 收購 專用魔力賦予卷軸 道具."),                                // player broadcast
		notice("2", "恭喜 凱一 成為了鍛造的一代宗師！"),
		notice("2", "伺服器將於 06:00 進行定期維修，請玩家提前下線。"),
		notice("2", "凱一 已從 格倫貝爾納 那獲得了 卷軸 . (CHANNEL)"),
		notice("2", strings.Repeat("長", 190)+"獲得"+strings.Repeat("字", 10)+"道具."),
		notice("2", ""),
	}
	for _, m := range cases {
		if got, ok := dropsText(m); ok {
			t.Errorf("%s/%s %q accepted as %q", m.Opcode, m.Type, m.Message, got)
		}
	}
}

func TestDropsTextLengthIsUTF16(t *testing.T) {
	// 😀 counts 2 like JS; 99 of them + "獲得道具." = 203 units > 200.
	long := "獲得" + strings.Repeat("😀", 98) + "道具."
	if _, ok := dropsText(notice("2", long)); ok {
		t.Fatalf("UTF-16 length %d accepted", utf16Len(long))
	}
	ok200 := strings.Repeat("甲", 194) + "獲得乙道具." // exactly 200
	if _, ok := dropsText(notice("2", ok200)); !ok {
		t.Fatalf("200-unit text rejected (len %d)", utf16Len(ok200))
	}
}

func TestGameServerForIP(t *testing.T) {
	for ip, want := range map[string]string{
		"210.208.80.31": "娜歐", "210.208.80.58": "娜歐", "210.208.80.3": "貝婷",
		"210.208.80.56": "貝婷", "210.208.80.21": "愛麗沙", "210.208.80.57": "愛麗沙",
		"210.208.80.1": "", "1.2.3.4": "",
	} {
		if got := gameServerForIP(ip); got != want {
			t.Errorf("%s: got %q want %q", ip, got, want)
		}
	}
	if n := len(gameServerByIP); n != 42 {
		t.Fatalf("table has %d unique IPs, want 42", n)
	}
}

func TestGameServerForConns(t *testing.T) {
	c := func(ips ...string) []pcaputil.ClientConnection {
		var out []pcaputil.ClientConnection
		for _, ip := range ips {
			out = append(out, pcaputil.ClientConnection{ServerIP: ip})
		}
		return out
	}
	if got := gameServerForConns(c("210.208.80.10", "210.208.80.33")); got != "娜歐" {
		t.Errorf("got %q", got)
	}
	if got := gameServerForConns(c("210.208.80.33", "210.208.80.34")); got != "娜歐" {
		t.Errorf("same server twice: got %q", got)
	}
	if got := gameServerForConns(c("210.208.80.33", "210.208.80.13")); got != "" {
		t.Errorf("two servers must be unknown, got %q", got)
	}
	if got := gameServerForConns(nil); got != "" {
		t.Errorf("no conns: got %q", got)
	}
}

// fakeDrops is a test Worker: replies with the queued statuses in order.
type fakeDrops struct {
	mu      sync.Mutex
	replies []func(w http.ResponseWriter)
	reqs    []dropsWireBody
	headers []http.Header
}

func (f *fakeDrops) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	b, _ := io.ReadAll(r.Body)
	var body dropsWireBody
	_ = json.Unmarshal(b, &body)
	f.mu.Lock()
	f.reqs = append(f.reqs, body)
	f.headers = append(f.headers, r.Header.Clone())
	var reply func(http.ResponseWriter)
	if len(f.replies) > 0 {
		reply, f.replies = f.replies[0], f.replies[1:]
	}
	f.mu.Unlock()
	if reply == nil {
		reply = jsonReply(200, `{"accepted":1,"dropped":0,"nextAfterSec":30}`)
	}
	reply(w)
}

func (f *fakeDrops) count() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.reqs)
}

func jsonReply(status int, body string) func(http.ResponseWriter) {
	return func(w http.ResponseWriter) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_, _ = io.WriteString(w, body)
	}
}

type testClock struct{ t time.Time }

func (c *testClock) now() time.Time          { return c.t }
func (c *testClock) advance(d time.Duration) { c.t = c.t.Add(d) }
func (c *testClock) ms() int64               { return c.t.UnixMilli() }
func (c *testClock) item(text string) *event.EventGameMessage {
	return &event.EventGameMessage{Opcode: "526D", Type: "2", Message: text, AtMs: c.ms()}
}

func newTestDrops(t *testing.T, f *fakeDrops) (*dropsUploader, *testClock, *string) {
	t.Helper()
	srv := httptest.NewServer(f)
	t.Cleanup(srv.Close)
	clk := &testClock{t: time.UnixMilli(1_796_635_900_000)}
	server := "娜歐"
	u := newDropsUploader()
	u.url, u.now = srv.URL, clk.now
	u.code = func() (string, bool) { return testDropsCode, true }
	u.server = func() string { return server }
	u.SetEnabled(true)
	return u, clk, &server
}

func TestDropsDisabledSendsNothing(t *testing.T) {
	f := &fakeDrops{}
	u, clk, _ := newTestDrops(t, f)
	u.SetEnabled(false)
	u.add(clk.item(dropsSamples[0]))
	clk.advance(time.Hour)
	u.trySend(context.Background())
	if f.count() != 0 || len(u.queue) != 0 {
		t.Fatalf("disabled: %d requests, %d queued", f.count(), len(u.queue))
	}
}

func TestDropsSendsBatchVerbatim(t *testing.T) {
	f := &fakeDrops{}
	u, clk, _ := newTestDrops(t, f)
	for _, s := range dropsSamples {
		u.add(clk.item(s))
	}
	u.add(clk.item("一般系統訊息"))
	u.trySend(context.Background()) // first send needs no wait
	if f.count() != 1 {
		t.Fatalf("requests = %d", f.count())
	}
	got := f.reqs[0]
	if got.V != 1 || got.Server != "娜歐" || got.ClientNow != clk.ms() || len(got.Items) != 4 {
		t.Fatalf("body = %+v", got)
	}
	for i, it := range got.Items {
		if it.Text != dropsSamples[i] || it.At != clk.ms() {
			t.Errorf("item %d = %+v", i, it)
		}
	}
	h := f.headers[0]
	if h.Get("Authorization") != testDropsCode || h.Get("Content-Type") != "application/json" {
		t.Errorf("headers = %v", h)
	}
	if len(u.queue) != 0 {
		t.Errorf("queue not cleared: %d", len(u.queue))
	}
	if st := u.status(); st.LastCount != 4 || st.LastAtMs != clk.ms() {
		t.Errorf("status = %+v", st)
	}
}

func TestDropsGapFollowsNextAfterSec(t *testing.T) {
	f := &fakeDrops{replies: []func(http.ResponseWriter){jsonReply(200, `{"accepted":1,"dropped":0,"nextAfterSec":90}`)}}
	u, clk, _ := newTestDrops(t, f)
	u.add(clk.item(dropsSamples[0]))
	u.trySend(context.Background())
	u.add(clk.item(dropsSamples[1]))
	clk.advance(89 * time.Second)
	u.trySend(context.Background())
	if f.count() != 1 {
		t.Fatalf("sent before nextAfterSec: %d", f.count())
	}
	clk.advance(time.Second)
	u.trySend(context.Background())
	if f.count() != 2 {
		t.Fatalf("not sent after nextAfterSec: %d", f.count())
	}
}

func TestDropsDefaultGapIs30s(t *testing.T) {
	f := &fakeDrops{replies: []func(http.ResponseWriter){jsonReply(200, `{"accepted":1,"dropped":0}`)}}
	u, clk, _ := newTestDrops(t, f)
	u.add(clk.item(dropsSamples[0]))
	u.trySend(context.Background())
	u.add(clk.item(dropsSamples[1]))
	clk.advance(29 * time.Second)
	u.trySend(context.Background())
	clk.advance(time.Second)
	if f.count() != 1 {
		t.Fatalf("sent within 30s")
	}
	u.trySend(context.Background())
	if f.count() != 2 {
		t.Fatalf("not sent at 30s")
	}
}

func TestDrops400DropsBatch(t *testing.T) {
	f := &fakeDrops{replies: []func(http.ResponseWriter){jsonReply(400, `{"error":"bad request"}`)}}
	u, clk, _ := newTestDrops(t, f)
	u.add(clk.item(dropsSamples[0]))
	u.trySend(context.Background())
	if len(u.queue) != 0 {
		t.Fatalf("400 kept the batch")
	}
	clk.advance(time.Hour)
	u.trySend(context.Background()) // only a heartbeat may follow
	if f.count() != 2 || len(f.reqs[1].Items) != 0 {
		t.Fatalf("400 retried: %+v", f.reqs)
	}
}

func TestDrops401And403StopUntilRestart(t *testing.T) {
	for _, r := range []struct {
		status int
		body   string
	}{{401, `{"error":"invalid"}`}, {401, `{"error":"expired"}`}, {403, `{"error":"banned"}`}} {
		f := &fakeDrops{replies: []func(http.ResponseWriter){jsonReply(r.status, r.body)}}
		u, clk, _ := newTestDrops(t, f)
		u.add(clk.item(dropsSamples[0]))
		u.trySend(context.Background())
		u.SetEnabled(false)
		u.SetEnabled(true) // re-toggling does not resume
		u.add(clk.item(dropsSamples[1]))
		clk.advance(time.Hour)
		u.trySend(context.Background())
		if f.count() != 1 || len(u.queue) != 0 {
			t.Errorf("%d %s: requests=%d queued=%d", r.status, r.body, f.count(), len(u.queue))
		}
	}
}

func TestDrops429KeepsQueueAndWaitsGap(t *testing.T) {
	f := &fakeDrops{replies: []func(http.ResponseWriter){
		jsonReply(200, `{"accepted":1,"dropped":0,"nextAfterSec":45}`),
		jsonReply(429, `{"error":"too frequent"}`),
	}}
	u, clk, _ := newTestDrops(t, f)
	u.add(clk.item(dropsSamples[0]))
	u.trySend(context.Background())
	clk.advance(45 * time.Second)
	u.add(clk.item(dropsSamples[1]))
	u.trySend(context.Background()) // 429
	if len(u.queue) != 1 {
		t.Fatalf("429 dropped the batch")
	}
	clk.advance(44 * time.Second)
	u.trySend(context.Background())
	if f.count() != 2 {
		t.Fatalf("retried before the last nextAfterSec")
	}
	clk.advance(time.Second)
	u.trySend(context.Background())
	if f.count() != 3 || len(u.queue) != 0 {
		t.Fatalf("requests=%d queued=%d", f.count(), len(u.queue))
	}
}

func TestDrops503BacksOffExponentially(t *testing.T) {
	f := &fakeDrops{}
	for range 7 {
		f.replies = append(f.replies, jsonReply(503, `{"error":"unavailable"}`))
	}
	u, clk, _ := newTestDrops(t, f)
	u.add(clk.item(dropsSamples[0]))
	u.trySend(context.Background())
	for i, want := range []time.Duration{30, 60, 120, 240, 480, 600, 600} {
		want *= time.Second
		if u.nextAt.Sub(clk.t) != want {
			t.Fatalf("attempt %d: wait %v, want %v", i+1, u.nextAt.Sub(clk.t), want)
		}
		if len(u.queue) != 1 {
			t.Fatalf("503 dropped the batch")
		}
		clk.advance(want)
		u.trySend(context.Background())
	}
	if f.count() != 8 || len(u.queue) != 0 {
		t.Fatalf("requests=%d queued=%d", f.count(), len(u.queue))
	}
	if u.backoff != 0 {
		t.Fatalf("backoff not reset after 200")
	}
}

func TestDropsNetworkErrorBacksOff(t *testing.T) {
	u, clk, _ := newTestDrops(t, &fakeDrops{})
	u.url = "http://127.0.0.1:1/api/drops/report"
	u.add(clk.item(dropsSamples[0]))
	u.trySend(context.Background())
	if len(u.queue) != 1 || u.nextAt.Sub(clk.t) != 30*time.Second {
		t.Fatalf("queued=%d wait=%v", len(u.queue), u.nextAt.Sub(clk.t))
	}
}

func TestDropsUnknownServerNotQueued(t *testing.T) {
	f := &fakeDrops{}
	u, clk, srv := newTestDrops(t, f)
	*srv = ""
	u.add(clk.item(dropsSamples[0]))
	if len(u.queue) != 0 {
		t.Fatal("queued without a server")
	}
}

func TestDropsBatchIsOneServer(t *testing.T) {
	f := &fakeDrops{}
	u, clk, srv := newTestDrops(t, f)
	u.add(clk.item(dropsSamples[0]))
	*srv = "貝婷"
	u.add(clk.item(dropsSamples[1]))
	u.trySend(context.Background())
	clk.advance(30 * time.Second)
	u.trySend(context.Background())
	if f.count() != 2 || f.reqs[0].Server != "娜歐" || f.reqs[1].Server != "貝婷" ||
		len(f.reqs[0].Items) != 1 || len(f.reqs[1].Items) != 1 {
		t.Fatalf("reqs = %+v", f.reqs)
	}
}

func TestDropsBatchCapsAt200AndBodySize(t *testing.T) {
	f := &fakeDrops{}
	u, clk, _ := newTestDrops(t, f)
	for range 250 {
		u.add(clk.item(dropsSamples[3]))
	}
	u.trySend(context.Background())
	if n := len(f.reqs[0].Items); n != 200 {
		t.Fatalf("batch = %d items", n)
	}
	// 200 long CJK lines exceed 64 KB; the batch must split by size.
	u2, clk2, _ := newTestDrops(t, f)
	long := strings.Repeat("甲", 190) + "獲得乙道具."
	for range 200 {
		u2.add(clk2.item(long))
	}
	u2.trySend(context.Background())
	last := f.reqs[len(f.reqs)-1]
	b, _ := json.Marshal(last)
	if len(last.Items) >= 200 || len(b) > dropsBodyMax {
		t.Fatalf("items=%d bytes=%d", len(last.Items), len(b))
	}
	if len(u2.queue) != 200-len(last.Items) {
		t.Fatalf("leftover %d", len(u2.queue))
	}
}

func TestDropsQueueCapDropsOldest(t *testing.T) {
	u, clk, _ := newTestDrops(t, &fakeDrops{})
	for i := range dropsQueueMax + 5 {
		m := clk.item(dropsSamples[0])
		m.AtMs += int64(i)
		u.add(m)
	}
	if len(u.queue) != dropsQueueMax || u.queue[0].at != clk.ms()+5 {
		t.Fatalf("len=%d first=%d", len(u.queue), u.queue[0].at-clk.ms())
	}
}

func TestDropsOlderThan23hDropped(t *testing.T) {
	f := &fakeDrops{}
	u, clk, _ := newTestDrops(t, f)
	old := clk.item(dropsSamples[0])
	old.AtMs -= (23*time.Hour + time.Second).Milliseconds()
	u.add(old)
	u.trySend(context.Background()) // the stale item is pruned; an empty heartbeat goes instead
	if f.count() != 1 || len(f.reqs[0].Items) != 0 || len(u.queue) != 0 {
		t.Fatalf("stale item: requests=%+v queued=%d", f.reqs, len(u.queue))
	}
	clk.advance(dropsDefaultGap)
	u.add(clk.item(dropsSamples[1]))
	u.add(old)
	u.trySend(context.Background())
	if f.count() != 2 || len(f.reqs[1].Items) != 1 {
		t.Fatalf("reqs = %+v", f.reqs)
	}
}

func TestDropsNoCodeNoRequest(t *testing.T) {
	f := &fakeDrops{}
	u, clk, _ := newTestDrops(t, f)
	u.code = func() (string, bool) { return "", false }
	u.add(clk.item(dropsSamples[0]))
	u.trySend(context.Background())
	if f.count() != 0 {
		t.Fatal("sent without a code")
	}
	if d, ok := u.due(); !ok || d != dropsDefaultGap {
		t.Fatalf("no code must wait a gap, not spin: due=%v ok=%v", d, ok)
	}
}

func TestDropsDisableClearsQueue(t *testing.T) {
	u, clk, _ := newTestDrops(t, &fakeDrops{})
	u.add(clk.item(dropsSamples[0]))
	u.SetEnabled(false)
	if len(u.queue) != 0 {
		t.Fatal("queue kept after disable")
	}
}

// runDrops wires an uploader (real clock) to a publisher, publishes one 上廣 and
// counts the requests that carried items; heartbeats have their own tests.
func runDrops(t *testing.T, enabled, readOnly bool) int {
	t.Helper()
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body dropsWireBody
		if b, _ := io.ReadAll(r.Body); json.Unmarshal(b, &body) == nil && len(body.Items) > 0 {
			hits.Add(1)
		}
		jsonReply(200, `{"accepted":1,"dropped":0,"nextAfterSec":30}`)(w)
	}))
	t.Cleanup(srv.Close)
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	pub := newEventPublisher(ctx, nil)
	pub.SetReadOnly(readOnly)
	u := newDropsUploader()
	u.url = srv.URL
	u.code = func() (string, bool) { return testDropsCode, true }
	u.server = func() string { return "愛麗沙" }
	u.replaying = pub.readOnly.Load // live code reads currentPub, which is this pub
	u.okAt = time.Now()             // no start-up heartbeat ahead of the 上廣
	u.SetEnabled(enabled)
	go u.run(ctx, pub)
	time.Sleep(50 * time.Millisecond)
	m := notice("2", dropsSamples[2])
	m.EventId, m.Id, m.AtMs = event.EventIdGameMessage, "0", time.Now().UnixMilli()
	pub.publish(m)
	pub.flushNow()
	time.Sleep(300 * time.Millisecond)
	return int(hits.Load())
}

func TestDropsRunEndToEnd(t *testing.T) {
	if n := runDrops(t, true, false); n != 1 {
		t.Fatalf("enabled live: %d requests", n)
	}
	if n := runDrops(t, false, false); n != 0 {
		t.Fatalf("disabled: %d requests", n)
	}
	if n := runDrops(t, true, true); n != 0 {
		t.Fatalf("replay (read-only): %d requests", n)
	}
}

func TestDropsStatusState(t *testing.T) {
	u := newDropsUploader()
	replaying, code, server := false, true, "娜歐"
	u.replaying = func() bool { return replaying }
	u.code = func() (string, bool) { return testDropsCode, code }
	u.server = func() string { return server }
	want := func(s string) {
		t.Helper()
		if got := u.status().State; got != s {
			t.Fatalf("state = %q, want %q", got, s)
		}
	}
	want("off")
	u.SetEnabled(true)
	want("on")
	server = ""
	want("noServer")
	code = false
	want("noLicense")
	u.mu.Lock()
	u.stopped = true
	u.mu.Unlock()
	want("rejected")
	replaying = true
	want("replay")
	u.SetEnabled(false)
	want("off")
}

func TestDropsHeartbeatSendsAnEmptyBatch(t *testing.T) {
	var raw string
	f := &fakeDrops{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		raw = string(b)
		r.Body = io.NopCloser(strings.NewReader(raw))
		f.ServeHTTP(w, r)
	}))
	t.Cleanup(srv.Close)
	u, clk, _ := newTestDrops(t, f)
	u.url = srv.URL

	u.trySend(context.Background()) // nothing queued: the first heartbeat goes at once
	if f.count() != 1 || f.reqs[0].Server != "娜歐" || len(f.reqs[0].Items) != 0 {
		t.Fatalf("heartbeat = %d requests, %+v", f.count(), f.reqs)
	}
	if !strings.Contains(raw, `"items":[]`) {
		t.Errorf("items must be an empty array, not null: %s", raw)
	}
	if st := u.status(); st.LastCount != 0 || st.LastAtMs != 0 {
		t.Errorf("a heartbeat must not show as an upload: %+v", st)
	}

	clk.advance(dropsHeartbeat - time.Second)
	u.trySend(context.Background())
	if f.count() != 1 {
		t.Fatal("heartbeat sent before its interval")
	}
	if d, ok := u.due(); !ok || d != time.Second {
		t.Fatalf("due = %v, %v; want the rest of the heartbeat interval", d, ok)
	}
	clk.advance(time.Second)
	u.trySend(context.Background())
	if f.count() != 2 {
		t.Fatalf("no heartbeat after %v: %d requests", dropsHeartbeat, f.count())
	}
}

func TestDropsHeartbeatWaitsAfterARealUpload(t *testing.T) {
	f := &fakeDrops{}
	u, clk, _ := newTestDrops(t, f)
	u.add(clk.item(dropsSamples[0]))
	u.trySend(context.Background())
	clk.advance(dropsDefaultGap)
	u.trySend(context.Background()) // queue empty, a gap later: too soon for a heartbeat
	if f.count() != 1 {
		t.Fatalf("requests = %d, want only the data upload", f.count())
	}
	clk.advance(dropsHeartbeat - dropsDefaultGap)
	u.trySend(context.Background())
	if f.count() != 2 || len(f.reqs[1].Items) != 0 {
		t.Fatalf("want a heartbeat %v after the upload: %d requests", dropsHeartbeat, f.count())
	}
	if st := u.status(); st.LastCount != 1 {
		t.Errorf("the heartbeat overwrote the last upload: %+v", st)
	}
}

func TestDropsNoHeartbeatOffServerOrInReplay(t *testing.T) {
	f := &fakeDrops{}
	u, clk, server := newTestDrops(t, f)
	*server = ""
	u.trySend(context.Background())
	*server = "娜歐"
	replaying := true
	u.replaying = func() bool { return replaying }
	clk.advance(time.Hour)
	u.trySend(context.Background())
	if f.count() != 0 {
		t.Fatalf("heartbeat sent off a server or while replaying: %d", f.count())
	}
	replaying = false
	clk.advance(time.Hour)
	u.trySend(context.Background())
	if f.count() != 1 {
		t.Fatalf("heartbeat must resume live on a server: %d", f.count())
	}
}

func TestDropsHeartbeat401Stops(t *testing.T) {
	f := &fakeDrops{replies: []func(http.ResponseWriter){jsonReply(401, `{"error":"bad code"}`)}}
	u, clk, _ := newTestDrops(t, f)
	u.trySend(context.Background())
	clk.advance(time.Hour)
	u.trySend(context.Background())
	if f.count() != 1 || u.status().State != "rejected" {
		t.Fatalf("401 on a heartbeat must stop: %d requests, %+v", f.count(), u.status())
	}
}
