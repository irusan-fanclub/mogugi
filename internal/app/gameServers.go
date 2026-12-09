package app

import (
	"sync/atomic"

	"github.com/irusan-fanclub/mogugi/lib/pcaputil"
)

// Taiwan channel-server IPs (port 11022), per iruneko
// knowledge/protocol/server-endpoints.md; rows CH1..CH13 then HOUSE.
var gameServerIPs = map[string][14]string{
	"娜歐": {"210.208.80.31", "210.208.80.32", "210.208.80.33", "210.208.80.34", "210.208.80.35", "210.208.80.36", "210.208.80.37",
		"210.208.80.41", "210.208.80.42", "210.208.80.43", "210.208.80.44", "210.208.80.45", "210.208.80.51", "210.208.80.58"},
	"貝婷": {"210.208.80.11", "210.208.80.12", "210.208.80.13", "210.208.80.14", "210.208.80.15", "210.208.80.16", "210.208.80.17",
		"210.208.80.18", "210.208.80.19", "210.208.80.20", "210.208.80.3", "210.208.80.52", "210.208.80.53", "210.208.80.56"},
	"愛麗沙": {"210.208.80.21", "210.208.80.22", "210.208.80.23", "210.208.80.24", "210.208.80.25", "210.208.80.26", "210.208.80.27",
		"210.208.80.28", "210.208.80.29", "210.208.80.30", "210.208.80.50", "210.208.80.54", "210.208.80.55", "210.208.80.57"},
}

var gameServerByIP = func() map[string]string {
	m := map[string]string{}
	for name, ips := range gameServerIPs {
		for _, ip := range ips {
			m[ip] = name
		}
	}
	return m
}()

// gameServerForIP maps a channel-server IP to 娜歐/貝婷/愛麗沙 ("" = unknown).
func gameServerForIP(ip string) string { return gameServerByIP[ip] }

// gameServerForConns names the one server the client is on; "" when none
// or more than one (e.g. two clients on different servers).
func gameServerForConns(conns []pcaputil.ClientConnection) string {
	found := ""
	for _, c := range conns {
		s := gameServerForIP(c.ServerIP)
		if s == "" {
			continue
		}
		if found != "" && found != s {
			return ""
		}
		found = s
	}
	return found
}

// currentGameServer is refreshed by the connection watchdog's poll.
var currentGameServer atomic.Value // string

func setCurrentGameServer(s string) { currentGameServer.Store(s) }

func getCurrentGameServer() string {
	s, _ := currentGameServer.Load().(string)
	return s
}
