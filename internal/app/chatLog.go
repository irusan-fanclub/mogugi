package app

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/irusan-fanclub/mogugi/lib/event"
)

const chatSearchMax = 500

var (
	chatDateRe = regexp.MustCompile(`^\d{8}$`)
	chatFileRe = regexp.MustCompile(`^chat_(\d{8})\.ndjson$`)
)

func chatDir() string { return DataPath("logs", "chat") }

// chatFileName names the file for the local date of at (unix seconds).
func chatFileName(at int64) string {
	return "chat_" + time.Unix(at, 0).Format("20060102") + ".ndjson"
}

// appendChatEvents appends each event to its day file (open, write, close).
func appendChatEvents(evs []*event.EventGameMessage) error {
	if len(evs) == 0 {
		return nil
	}
	byFile := map[string][]byte{}
	var order []string
	for _, e := range evs {
		b, err := json.Marshal(e)
		if err != nil {
			continue
		}
		n := chatFileName(e.At)
		if _, ok := byFile[n]; !ok {
			order = append(order, n)
		}
		byFile[n] = append(append(byFile[n], b...), '\n')
	}
	if err := os.MkdirAll(chatDir(), 0o755); err != nil {
		return err
	}
	var errs []error
	for _, n := range order {
		f, err := os.OpenFile(filepath.Join(chatDir(), n), os.O_APPEND|os.O_CREATE|os.O_RDWR, 0o644)
		if err != nil {
			errs = append(errs, err)
			continue
		}
		data := byFile[n]
		if info, serr := f.Stat(); serr == nil && info.Size() > 0 {
			// A crash can leave a partial last line; start a fresh one.
			last := make([]byte, 1)
			if _, rerr := f.ReadAt(last, info.Size()-1); rerr == nil && last[0] != '\n' {
				data = append([]byte{'\n'}, data...)
			}
		}
		if _, err := f.Write(data); err != nil {
			errs = append(errs, err)
		}
		if err := f.Close(); err != nil {
			errs = append(errs, err)
		}
	}
	return errors.Join(errs...)
}

// runChatLogWriter persists live game messages; replay (read-only) never writes.
func runChatLogWriter(ctx context.Context, pub *eventPublisher) {
	// Never closed: see runPacketWriter for why.
	ch := make(chan []event.IEvent, 1000)
	pub.addClientFiltered(ctx, ch, true, func(e event.IEvent) bool {
		return e.GetEventId() == event.EventIdGameMessage
	})
	for {
		select {
		case <-ctx.Done():
			return
		case batch := <-ch:
			var evs []*event.EventGameMessage
			for _, e := range batch {
				if m, ok := e.(*event.EventGameMessage); ok {
					evs = append(evs, m)
				}
			}
			if err := appendChatEvents(evs); err != nil {
				logger.Println("chat log write failed:", err)
			}
		}
	}
}

type chatDay struct {
	Date  string `json:"date"`
	Bytes int64  `json:"bytes"`
}

// listChatDays returns the day files, newest first.
func listChatDays() ([]chatDay, error) {
	ents, err := os.ReadDir(chatDir())
	if errors.Is(err, os.ErrNotExist) {
		return []chatDay{}, nil
	}
	if err != nil {
		return nil, err
	}
	days := []chatDay{}
	for _, e := range ents {
		m := chatFileRe.FindStringSubmatch(e.Name())
		if m == nil || e.IsDir() {
			continue
		}
		info, err := e.Info()
		if err != nil {
			continue
		}
		days = append(days, chatDay{Date: m[1], Bytes: info.Size()})
	}
	sort.Slice(days, func(i, j int) bool { return days[i].Date > days[j].Date })
	return days, nil
}

// readChatDay reads one day; unparseable lines (e.g. a crash cut) are skipped.
func readChatDay(date string) ([]event.EventGameMessage, error) {
	if !chatDateRe.MatchString(date) {
		return nil, fmt.Errorf("bad date %q", date)
	}
	f, err := os.Open(filepath.Join(chatDir(), "chat_"+date+".ndjson"))
	if errors.Is(err, os.ErrNotExist) {
		return []event.EventGameMessage{}, nil
	}
	if err != nil {
		return nil, err
	}
	defer f.Close()
	out := []event.EventGameMessage{}
	r := bufio.NewReaderSize(f, 64*1024)
	for {
		line, rerr := r.ReadBytes('\n')
		if len(line) > 0 {
			var m event.EventGameMessage
			if json.Unmarshal(line, &m) == nil && m.EventId == event.EventIdGameMessage {
				out = append(out, m)
			}
		}
		if rerr != nil {
			break
		}
	}
	return out, nil
}

type chatHit struct {
	Date  string                 `json:"date"`
	Index int                    `json:"index"`
	Event event.EventGameMessage `json:"event"`
}

type chatSearchQuery struct {
	Q, Name, From, To, Cursor string
	Limit                     int
}

type chatSearchResult struct {
	Items []chatHit `json:"items"`
	Next  string    `json:"next"`
}

// searchChat returns matches newest first; next resumes at the first
// unreturned match (inclusive) and is empty when nothing remains.
func searchChat(q chatSearchQuery) ([]chatHit, string, error) {
	for _, d := range []string{q.From, q.To} {
		if d != "" && !chatDateRe.MatchString(d) {
			return nil, "", fmt.Errorf("bad date %q", d)
		}
	}
	curDate, curIdx := "", -1
	if q.Cursor != "" {
		d, i, ok := strings.Cut(q.Cursor, ":")
		n, err := strconv.Atoi(i)
		if !ok || !chatDateRe.MatchString(d) || err != nil || n < 0 {
			return nil, "", fmt.Errorf("bad cursor %q", q.Cursor)
		}
		curDate, curIdx = d, n
	}
	limit := q.Limit
	if limit <= 0 || limit > chatSearchMax {
		limit = chatSearchMax
	}
	days, err := listChatDays()
	if err != nil {
		return nil, "", err
	}
	needle := strings.ToLower(q.Q)
	hits := []chatHit{}
	for _, d := range days {
		if (q.From != "" && d.Date < q.From) || (q.To != "" && d.Date > q.To) ||
			(curDate != "" && d.Date > curDate) {
			continue
		}
		evs, err := readChatDay(d.Date)
		if err != nil {
			return nil, "", err
		}
		start := len(evs) - 1
		if d.Date == curDate && curIdx < start {
			start = curIdx
		}
		for i := start; i >= 0; i-- {
			e := evs[i]
			if q.Name != "" && e.From != q.Name {
				continue
			}
			if needle != "" && !strings.Contains(strings.ToLower(e.From), needle) &&
				!strings.Contains(strings.ToLower(e.Message), needle) {
				continue
			}
			if len(hits) == limit {
				return hits, d.Date + ":" + strconv.Itoa(i), nil
			}
			hits = append(hits, chatHit{Date: d.Date, Index: i, Event: e})
		}
	}
	return hits, "", nil
}

func httpHandlerChatDays(w http.ResponseWriter, r *http.Request) {
	days, err := listChatDays()
	if err != nil {
		writeLicenseJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	writeLicenseJSON(w, http.StatusOK, days)
}

func httpHandlerChatDay(w http.ResponseWriter, r *http.Request) {
	date := r.URL.Query().Get("date")
	if !chatDateRe.MatchString(date) {
		writeLicenseJSON(w, http.StatusBadRequest, map[string]string{"error": "bad date"})
		return
	}
	evs, err := readChatDay(date)
	if err != nil {
		writeLicenseJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	writeLicenseJSON(w, http.StatusOK, evs)
}

func httpHandlerChatSearch(w http.ResponseWriter, r *http.Request) {
	v := r.URL.Query()
	limit, _ := strconv.Atoi(v.Get("limit"))
	hits, next, err := searchChat(chatSearchQuery{
		Q: v.Get("q"), Name: v.Get("name"), From: v.Get("from"), To: v.Get("to"),
		Cursor: v.Get("cursor"), Limit: limit,
	})
	if err != nil {
		writeLicenseJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	writeLicenseJSON(w, http.StatusOK, chatSearchResult{Items: hits, Next: next})
}
