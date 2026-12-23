package pcaputil

import "testing"

func conn(pid uint32, ip, port string) ClientConnection {
	return ClientConnection{PID: pid, ServerIP: ip, ServerPort: port}
}

// Addresses from a user's log with a Taiwan and a Japan client open together.
var (
	twGame  = conn(1, "210.208.80.11", "11022")
	twChat  = conn(1, "210.208.80.10", "8004")
	twShop  = conn(1, "203.0.113.5", "443")
	jpGame  = conn(2, "54.250.200.139", "11020")
	jpOther = conn(2, "13.158.169.226", "47611")
)

func TestPreferTaiwan(t *testing.T) {
	alive := map[uint32]bool{1: true, 2: true, 3: true}
	seen := map[uint32]bool{}
	filter := func(conns ...ClientConnection) string {
		return FilterForConns(preferTaiwan(conns, seen, func(pid uint32) bool { return alive[pid] }))
	}
	const tw = "tcp and (src net 210.208.80.0/24)"
	const jp = "tcp and (src net 54.250.200.0/24)"

	if got := filter(jpGame); got != jp {
		t.Errorf("Japan alone: %q", got)
	}
	if got := filter(jpGame, twGame, jpOther, twChat); got != tw {
		t.Errorf("both open: %q", got)
	}
	// Between two servers the Taiwan client may hold no game connection.
	if got := filter(jpGame, twShop); got != "" {
		t.Errorf("Taiwan client reconnecting: %q", got)
	}
	if got := filter(jpGame); got != "" {
		t.Errorf("Taiwan client without connections: %q", got)
	}
	alive[1] = false
	if got := filter(jpGame); got != jp {
		t.Errorf("Taiwan client closed: %q", got)
	}
}

func TestPreferTaiwanKeepsEveryTaiwanClient(t *testing.T) {
	second := conn(3, "210.208.80.33", "11022")
	got := preferTaiwan([]ClientConnection{twGame, jpGame, second}, map[uint32]bool{}, func(uint32) bool { return true })
	if len(got) != 2 || got[0] != twGame || got[1] != second {
		t.Fatalf("followed = %+v", got)
	}
}
