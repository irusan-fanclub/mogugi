package packet

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/gopacket/gopacket"
	"github.com/gopacket/gopacket/layers"
	"github.com/gopacket/gopacket/pcapgo"
)

// The capture file must reach disk without Close: app quit only cancels ctx.
func TestCaptureLogFlushesWithoutClose(t *testing.T) {
	fd, err := os.Create(filepath.Join(t.TempDir(), "cap.pcapng"))
	if err != nil {
		t.Fatal(err)
	}
	defer fd.Close()
	w, err := pcapgo.NewNgWriter(fd, layers.LinkTypeEthernet)
	if err != nil {
		t.Fatal(err)
	}
	r := &GameServerPacketReader{}
	size := func() int64 { st, _ := fd.Stat(); return st.Size() }
	pkt := make([]byte, 60)
	ci := gopacket.CaptureInfo{Timestamp: time.Now(), CaptureLength: 60, Length: 60}

	r.writeLog(w, ci, pkt) // first write: flush due immediately
	first := size()
	if first == 0 {
		t.Fatal("first packet not flushed")
	}
	r.writeLog(w, ci, pkt) // within a second: stays buffered
	if size() != first {
		t.Fatal("flushed before the interval")
	}
	r.flushLog(w) // end of the read loop
	if size() <= first {
		t.Fatal("final flush did not write the buffered packet")
	}

	r.Close()
	r.writeLog(w, ci, pkt) // after Close: ignored, no panic
}
