package app

import (
	"context"
	"fmt"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/irusan-fanclub/mogugi/lib/event"
)

func chatTestDir(t *testing.T) {
	t.Helper()
	old := dataDirOverride
	dataDirOverride = t.TempDir()
	t.Cleanup(func() { dataDirOverride = old })
}

func gm(at time.Time, from, msg string) *event.EventGameMessage {
	return &event.EventGameMessage{
		EventBase: event.EventBase{EventId: event.EventIdGameMessage, At: at.Unix(), Id: "1"},
		AtMs:      at.UnixMilli(), Opcode: "526C", Type: "chat", From: from,
		SenderKind: "player", Message: msg,
	}
}

func writeChatDay(t *testing.T, day time.Time, evs ...*event.EventGameMessage) {
	t.Helper()
	for _, e := range evs {
		e.At = day.Unix()
	}
	if err := appendChatEvents(evs); err != nil {
		t.Fatal(err)
	}
}

func TestChatFileNameLocalDate(t *testing.T) {
	mid := time.Date(2026, 12, 8, 0, 0, 0, 0, time.Local)
	a, b := chatFileName(mid.Unix()-1), chatFileName(mid.Unix())
	if a == b || a != "chat_20261207.ndjson" || b != "chat_20261208.ndjson" {
		t.Fatalf("%s %s", a, b)
	}
}

func TestAppendChatEventsRollsOverMidnight(t *testing.T) {
	chatTestDir(t)
	mid := time.Date(2026, 12, 8, 0, 0, 0, 0, time.Local)
	err := appendChatEvents([]*event.EventGameMessage{
		gm(mid.Add(-time.Second), "a", "x"), gm(mid, "b", "y"),
	})
	if err != nil {
		t.Fatal(err)
	}
	for _, d := range []string{"20261207", "20261208"} {
		b, err := os.ReadFile(filepath.Join(chatDir(), "chat_"+d+".ndjson"))
		if err != nil || strings.Count(string(b), "\n") != 1 {
			t.Fatalf("%s: %v %q", d, err, b)
		}
	}
}

func TestReadChatDaySkipsTruncatedLine(t *testing.T) {
	chatTestDir(t)
	day := time.Date(2026, 12, 8, 10, 0, 0, 0, time.Local)
	writeChatDay(t, day, gm(day, "a", "1"), gm(day, "b", "2"))
	p := filepath.Join(chatDir(), "chat_20261208.ndjson")
	f, _ := os.OpenFile(p, os.O_APPEND|os.O_WRONLY, 0o644)
	f.WriteString(`{"EventId":45,"From":"c","Mess`)
	f.Close()
	evs, err := readChatDay("20261208")
	if err != nil || len(evs) != 2 {
		t.Fatalf("%v %d", err, len(evs))
	}
	if evs, err := readChatDay("20250101"); err != nil || len(evs) != 0 {
		t.Fatalf("missing: %v %d", err, len(evs))
	}
}

func TestListChatDaysNewestFirst(t *testing.T) {
	chatTestDir(t)
	os.MkdirAll(chatDir(), 0o755)
	for _, n := range []string{"chat_20261206.ndjson", "chat_20261208.ndjson", "notes.txt"} {
		os.WriteFile(filepath.Join(chatDir(), n), []byte("{}\n"), 0o644)
	}
	days, err := listChatDays()
	if err != nil || len(days) != 2 || days[0].Date != "20261208" || days[1].Date != "20261206" || days[0].Bytes != 3 {
		t.Fatalf("%v %+v", err, days)
	}
}

func fillDays(t *testing.T, n int, from, msg string, days ...int) {
	t.Helper()
	for _, d := range days {
		day := time.Date(2026, 12, d, 12, 0, 0, 0, time.Local)
		var evs []*event.EventGameMessage
		for i := 0; i < n; i++ {
			evs = append(evs, gm(day, from, fmt.Sprintf("%s %d", msg, i)))
		}
		writeChatDay(t, day, evs...)
	}
}

func TestSearchChatNewestFirstAndLimit(t *testing.T) {
	chatTestDir(t)
	fillDays(t, 300, "p", "hi", 6, 7, 8)
	hits, next, err := searchChat(chatSearchQuery{Limit: 500})
	if err != nil || len(hits) != 500 || next == "" {
		t.Fatalf("%v %d %q", err, len(hits), next)
	}
	if hits[0].Date != "20261208" || hits[0].Index != 299 || hits[0].Event.Message != "hi 299" {
		t.Fatalf("%+v", hits[0])
	}
	hits, next, err = searchChat(chatSearchQuery{Limit: 500, Cursor: next})
	if err != nil || len(hits) != 400 || next != "" {
		t.Fatalf("%v %d %q", err, len(hits), next)
	}
	if hits[0].Date != "20261207" || hits[0].Index != 99 {
		t.Fatalf("%+v", hits[0])
	}
}

func TestSearchChatCaseInsensitiveAndName(t *testing.T) {
	chatTestDir(t)
	d7 := time.Date(2026, 12, 7, 12, 0, 0, 0, time.Local)
	d8 := time.Date(2026, 12, 8, 12, 0, 0, 0, time.Local)
	writeChatDay(t, d7, gm(d7, "小雞", "a"), gm(d7, "ABC", "b"))
	writeChatDay(t, d8, gm(d8, "x", "xABCx"), gm(d8, "小雞", "c"), gm(d8, "小雞二", "d"))
	hits, _, err := searchChat(chatSearchQuery{Q: "abc"})
	if err != nil || len(hits) != 2 {
		t.Fatalf("%v %d", err, len(hits))
	}
	hits, _, err = searchChat(chatSearchQuery{Name: "小雞"})
	if err != nil || len(hits) != 2 || hits[0].Date != "20261208" || hits[1].Date != "20261207" {
		t.Fatalf("%v %+v", err, hits)
	}
}

func TestSearchChatDateRange(t *testing.T) {
	chatTestDir(t)
	fillDays(t, 1, "p", "m", 6, 7, 8)
	hits, _, err := searchChat(chatSearchQuery{From: "20261207", To: "20261207"})
	if err != nil || len(hits) != 1 || hits[0].Date != "20261207" {
		t.Fatalf("%v %+v", err, hits)
	}
	hits, _, _ = searchChat(chatSearchQuery{From: "20261207"})
	if len(hits) != 2 {
		t.Fatalf("%d", len(hits))
	}
	if _, _, err := searchChat(chatSearchQuery{From: "../x"}); err == nil {
		t.Fatal("bad date accepted")
	}
	if _, _, err := searchChat(chatSearchQuery{Cursor: "..:1"}); err == nil {
		t.Fatal("bad cursor accepted")
	}
}

func TestChatEndpoints(t *testing.T) {
	chatTestDir(t)
	fillDays(t, 2, "p", "m", 8)
	for url, want := range map[string]int{
		"/api/chat/days":               200,
		"/api/chat?date=20261208":      200,
		"/api/chat?date=../x":          400,
		"/api/chat/search?q=m&limit=1": 200,
		"/api/chat/search?from=nope":   400,
	} {
		rec := httptest.NewRecorder()
		h := httpHandlerChatDay
		switch {
		case strings.HasPrefix(url, "/api/chat/days"):
			h = httpHandlerChatDays
		case strings.HasPrefix(url, "/api/chat/search"):
			h = httpHandlerChatSearch
		}
		h(rec, httptest.NewRequest("GET", url, nil))
		if rec.Code != want {
			t.Errorf("%s: %d want %d (%s)", url, rec.Code, want, rec.Body)
		}
	}
}

func TestChatWriterSkipsReadOnly(t *testing.T) {
	chatTestDir(t)
	p := newEventPublisherForTest(t)
	p.clientMap = make(map[uint32]*eventClient)
	p.SetReadOnly(true)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go runChatLogWriter(ctx, p)
	for i := 0; i < 100; i++ {
		p.Lock()
		n := len(p.clientMap)
		p.Unlock()
		if n > 0 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	p.publish(gm(time.Now(), "p", "m"))
	p.flushNow()
	time.Sleep(100 * time.Millisecond)
	if ents, _ := os.ReadDir(chatDir()); len(ents) != 0 {
		t.Fatalf("read-only wrote chat files: %v", ents)
	}
	// Control: when live, the same flow does write.
	p.SetReadOnly(false)
	p.publish(gm(time.Now(), "p", "m"))
	p.flushNow()
	for i := 0; i < 100; i++ {
		if ents, _ := os.ReadDir(chatDir()); len(ents) == 1 {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatal("live writer wrote nothing")
}

func TestAppendChatEventsAfterTruncatedTail(t *testing.T) {
	chatTestDir(t)
	day := time.Date(2026, 12, 8, 10, 0, 0, 0, time.Local)
	writeChatDay(t, day, gm(day, "a", "1"), gm(day, "b", "2"))
	p := filepath.Join(chatDir(), "chat_20261208.ndjson")
	f, _ := os.OpenFile(p, os.O_APPEND|os.O_WRONLY, 0o644)
	f.WriteString(`{"EventId":45,"From":"c","Mess`)
	f.Close()
	writeChatDay(t, day, gm(day, "d", "new"))
	evs, err := readChatDay("20261208")
	if err != nil || len(evs) != 3 || evs[2].Message != "new" {
		t.Fatalf("%v %+v", err, evs)
	}
}
