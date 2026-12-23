package packet

import (
	"fmt"
	"io"
	"net"
	"testing"
	"time"
)

// A stalled reader must not lose a login burst; the driver default buffer
// (1 MB) drops more than half of this one.
func TestOpenLiveBuffersABurst(t *testing.T) {
	h, err := openLive(`\Device\NPF_Loopback`)
	if err != nil {
		t.Skipf("no loopback capture: %v", err)
	}
	defer h.Close()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	if err := h.SetBPFFilter(fmt.Sprintf("tcp and src port %d", l.Addr().(*net.TCPAddr).Port)); err != nil {
		t.Fatal(err)
	}
	const burst = 3 << 20
	go func() {
		c, err := l.Accept()
		if err != nil {
			return
		}
		defer c.Close()
		b := make([]byte, 1400)
		for n := 0; n < burst; n += len(b) {
			if _, err := c.Write(b); err != nil {
				return
			}
		}
	}()
	c, err := net.DialTimeout("tcp", l.Addr().String(), 5*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	if n, err := io.Copy(io.Discard, c); err != nil || n < burst {
		t.Fatalf("received %d bytes, %v", n, err)
	}
	time.Sleep(200 * time.Millisecond)
	st, err := h.Stats()
	if err != nil {
		t.Fatal(err)
	}
	if st.PacketsReceived == 0 {
		t.Skip("the loopback adapter captured nothing")
	}
	if st.PacketsDropped != 0 {
		t.Fatalf("dropped %d of %d packets", st.PacketsDropped, st.PacketsReceived)
	}
}
