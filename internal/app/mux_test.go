package app

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestNewMuxRoutes(t *testing.T) {
	mux := NewMux(newEventPublisher(context.Background(), nil))
	for _, p := range []string{"/api/status", "/api/instance", "/api/license/status", "/"} {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, p, nil))
		if rec.Code == http.StatusNotFound {
			t.Fatalf("%s: 404", p)
		}
	}
	// License is inactive in tests: gated routes must still be gated.
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/config", nil))
	if rec.Code != http.StatusForbidden {
		t.Fatalf("/api/config without license: %d", rec.Code)
	}
	_, pattern := http.DefaultServeMux.Handler(httptest.NewRequest(http.MethodGet, "/api/status", nil))
	if pattern != "" {
		t.Fatalf("DefaultServeMux must stay untouched, got pattern %q", pattern)
	}
}

func TestStartServerAllPortsBusy(t *testing.T) {
	oldAuto, oldPort := autoPort, port
	defer func() { autoPort, port = oldAuto, oldPort }()
	autoPort, port = true, autoPortMin

	// A port already held by another process is busy too; just hold the rest.
	var held []net.Listener
	defer func() {
		for _, l := range held {
			l.Close()
		}
	}()
	for p := autoPortMin; p <= autoPortMax; p++ {
		if l, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", p)); err == nil {
			held = append(held, l)
		}
	}

	_, err := StartServer(context.Background(), ServerOptions{})
	var pe *PortError
	if !errors.As(err, &pe) || !pe.Auto {
		t.Fatalf("want *PortError with Auto, got %v", err)
	}
}

func TestChatRoutesLocalOnly(t *testing.T) {
	mux := NewMux(newEventPublisher(context.Background(), nil))
	do := func(path, remote, host string, desktop bool) string {
		r := httptest.NewRequest(http.MethodGet, path, nil)
		r.RemoteAddr, r.Host = remote, host
		if desktop {
			r = MarkDesktopRequest(r)
		}
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, r)
		return rec.Body.String()
	}
	for _, p := range []string{"/api/chat", "/api/chat/days", "/api/chat/search"} {
		if got := do(p, "192.168.1.9:5000", "192.168.1.2:8080", false); got != "forbidden\n" {
			t.Fatalf("%s from LAN: %q", p, got)
		}
		if got := do(p, "127.0.0.1:5000", "evil.example:8080", false); got != "forbidden\n" {
			t.Fatalf("%s rebinding host: %q", p, got)
		}
		// Loopback and desktop callers pass this gate (the license gate answers next).
		for _, got := range []string{do(p, "127.0.0.1:5000", "127.0.0.1:8080", false), do(p, "", "wails.localhost", true)} {
			if got != "license required\n" {
				t.Fatalf("%s local caller: %q", p, got)
			}
		}
	}
}
