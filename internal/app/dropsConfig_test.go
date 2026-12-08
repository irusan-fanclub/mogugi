package app

import (
	"encoding/json"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestContributeDropsDefaultOffAndRoundTrip(t *testing.T) {
	if defaultAppConfig().ContributeDrops {
		t.Fatal("contributeDrops must default to false")
	}
	cfg, msg := parseAppConfig("port = 8030\n")
	if msg != "" || cfg.ContributeDrops {
		t.Fatalf("missing key: %v %q", cfg.ContributeDrops, msg)
	}
	c := defaultAppConfig()
	c.ContributeDrops = true
	text := renderAppConfig(c)
	if !strings.Contains(text, "contributeDrops = true") || !strings.Contains(text, "上廣") || strings.Contains(text, "公告") {
		t.Fatalf("render:\n%s", text)
	}
	if got, _ := parseAppConfig(text); !got.ContributeDrops {
		t.Fatal("round trip lost contributeDrops")
	}
}

func putDrops(t *testing.T, body string) (int, dropsStatus) {
	t.Helper()
	rr := httptest.NewRecorder()
	httpHandlerDrops(rr, httptest.NewRequest("PUT", "/api/drops", strings.NewReader(body)))
	var st dropsStatus
	_ = json.Unmarshal(rr.Body.Bytes(), &st)
	return rr.Code, st
}

func TestDropsApiSavesAndApplies(t *testing.T) {
	withAppConfigDir(t)
	old := currentDrops
	t.Cleanup(func() { currentDrops = old })
	currentDrops = newDropsUploader()

	code, st := putDrops(t, `{"enabled":true}`)
	if code != 200 || !st.Enabled || !currentDrops.enabled.Load() || !appCfg.ContributeDrops {
		t.Fatalf("enable: code=%d st=%+v", code, st)
	}
	b, _ := os.ReadFile(appConfigPath())
	if !strings.Contains(string(b), "contributeDrops = true") {
		t.Fatalf("file not saved:\n%s", b)
	}
	// A settings-tab PUT that knows nothing about the switch keeps it.
	if rr := putConfig(t, `{"savePcapng":false,"autoOpenBrowser":true,"autoPort":true,"port":8030}`); rr.Code != 200 {
		t.Fatalf("config PUT %d %s", rr.Code, rr.Body.String())
	}
	if !appCfg.ContributeDrops {
		t.Fatal("config PUT cleared contributeDrops")
	}
	if code, st = putDrops(t, `{"enabled":false}`); code != 200 || st.Enabled || currentDrops.enabled.Load() {
		t.Fatalf("disable: code=%d st=%+v", code, st)
	}
	if code, _ = putDrops(t, `{}`); code != 400 {
		t.Fatalf("empty body: %d", code)
	}
}

func TestDropsApiWithoutUploaderReportsConfig(t *testing.T) {
	withAppConfigDir(t)
	old := currentDrops
	t.Cleanup(func() { currentDrops = old })
	currentDrops = nil // replay mode
	appCfg.ContributeDrops = true
	rr := httptest.NewRecorder()
	httpHandlerDrops(rr, httptest.NewRequest("GET", "/api/drops", nil))
	if rr.Code != 200 || !strings.Contains(rr.Body.String(), `"enabled":true`) {
		t.Fatalf("%d %s", rr.Code, rr.Body.String())
	}
}
