package app

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/irusan-fanclub/mogugi/lib/event"
	"github.com/irusan-fanclub/mogugi/lib/packet"
)

const defaultFixturesDir = "D:/Projects/MabinogiProjects/mogugi-fixtures"

// replayFixture feeds a real capture through a fresh publisher and returns
// every event it published; the test is skipped when the capture is absent.
func replayFixture(t *testing.T, name string) []event.IEvent {
	t.Helper()
	dir := os.Getenv("MOGUGI_FIXTURES")
	if dir == "" {
		dir = defaultFixturesDir
	}
	path := filepath.Join(dir, name)
	if _, err := os.Stat(path); err != nil {
		t.Skipf("fixture %s not available", path)
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	r, err := packet.NewGameServerPacketReader(&packet.GameServerPacketReaderOpt{
		Ctx: ctx, FileName: path, Quiet: true, NoStartDelay: true, NoCaptureFile: true,
	})
	if err != nil {
		t.Fatalf("open %s: %v", path, err)
	}

	p := newEventPublisherForTest(t)
	p.ownerId = 0 // the capture's 0x5209 sets the real owner
	var out []event.IEvent
	feed := func(gp *packet.GamePacket) {
		p.Lock()
		p.lastSentAt = time.Now() // keep publish buffering
		p.Unlock()
		p.handlePacket(gp)
		p.Lock()
		out = append(out, p.pendingEvents...)
		p.pendingEvents = p.pendingEvents[:0]
		p.Unlock()
	}
	for {
		select {
		case gp := <-r.PacketCh():
			if gp == nil {
				return out
			}
			feed(gp)
		case <-r.Finished():
			for {
				select {
				case gp := <-r.PacketCh():
					if gp == nil {
						return out
					}
					feed(gp)
				default:
					return out
				}
			}
		}
	}
}
