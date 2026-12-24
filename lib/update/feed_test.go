package update

import (
	"crypto/ed25519"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const goodSHA = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"

func goodFeed() Feed {
	u := "https://cdn.elden-mogu.com/mogugi/v0.7.0/mogugi_0.7.0.exe"
	return Feed{
		Schema: 1,
		App: &AppRelease{Version: "0.7.0", Files: []File{
			{Name: "mogugi_0.7.0.exe", URL: u, Size: 10, SHA256: goodSHA},
		}},
		Data: &DataRelease{Source: "tw-v173", BuildVersion: 9, Files: []File{
			{Name: "mabi_tw.sqlite", URL: "https://cdn.elden-mogu.com/mogugi-data/0123456789abcdef/mabi_tw.sqlite", Size: 5, SHA256: goodSHA},
			{Name: "icons.sqlite", URL: "https://cdn.elden-mogu.com/mogugi-data/0123456789abcdef/icons.sqlite", Size: 5, SHA256: strings.Repeat("b", 64)},
		}},
	}
}

func sign(t *testing.T, priv ed25519.PrivateKey, payload []byte) []byte {
	t.Helper()
	out, err := json.Marshal(map[string]any{
		"payload": json.RawMessage(payload),
		"sig":     base64.RawURLEncoding.EncodeToString(ed25519.Sign(priv, payload)),
	})
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func TestParseSignedOK(t *testing.T) {
	pub, priv, _ := ed25519.GenerateKey(nil)
	payload, _ := json.Marshal(goodFeed())
	f, p, err := ParseSigned(sign(t, priv, payload), hex.EncodeToString(pub), nil)
	if err != nil {
		t.Fatal(err)
	}
	if f.App == nil || f.App.Version != "0.7.0" || string(p) != string(payload) {
		t.Fatalf("bad result %+v", f)
	}
}

func TestParseSignedRejectsBadSig(t *testing.T) {
	pub, priv, _ := ed25519.GenerateKey(nil)
	pubHex := hex.EncodeToString(pub)
	payload, _ := json.Marshal(goodFeed())
	raw := sign(t, priv, payload)

	tampered := []byte(strings.Replace(string(raw), "0.7.0", "0.7.1", 1))
	if _, _, err := ParseSigned(tampered, pubHex, nil); err == nil {
		t.Error("tampered payload accepted")
	}
	noSig, _ := json.Marshal(map[string]any{"payload": json.RawMessage(payload)})
	if _, _, err := ParseSigned(noSig, pubHex, nil); err == nil {
		t.Error("missing sig accepted")
	}
	badEnc, _ := json.Marshal(map[string]any{"payload": json.RawMessage(payload), "sig": "!!not base64!!"})
	if _, _, err := ParseSigned(badEnc, pubHex, nil); err == nil {
		t.Error("non-base64url sig accepted")
	}
	big := append(append([]byte{}, raw...), []byte(strings.Repeat(" ", 64<<10))...)
	if _, _, err := ParseSigned(big, pubHex, nil); err == nil {
		t.Error("oversized body accepted")
	}
	otherPub, _, _ := ed25519.GenerateKey(nil)
	if _, _, err := ParseSigned(raw, hex.EncodeToString(otherPub), nil); err == nil {
		t.Error("wrong key accepted")
	}
	if _, _, err := ParseSigned(raw, "zz", nil); err == nil {
		t.Error("bad pub hex accepted")
	}
}

func TestValidateRejectsForeignHostAndPaths(t *testing.T) {
	cases := map[string]func(f *Feed){
		"foreign host": func(f *Feed) { f.App.Files[0].URL = "https://evil.example/mogugi_0.7.0.exe" },
		"http scheme":  func(f *Feed) { f.App.Files[0].URL = "http://cdn.elden-mogu.com/x.exe" },
		"dotdot name":  func(f *Feed) { f.App.Files[0].Name = "../x.exe" },
		"slash name":   func(f *Feed) { f.App.Files[0].Name = "a/b" },
		"backslash":    func(f *Feed) { f.Data.Files[0].Name = `a\b` },
		"size 0":       func(f *Feed) { f.Data.Files[0].Size = 0 },
		"short sha":    func(f *Feed) { f.Data.Files[0].SHA256 = goodSHA[:63] },
		"non-hex sha":  func(f *Feed) { f.Data.Files[0].SHA256 = strings.Repeat("g", 64) },
		"schema 2":     func(f *Feed) { f.Schema = 2 },
		"two exes": func(f *Feed) {
			f.App.Files = append(f.App.Files, File{Name: "b.exe", URL: f.App.Files[0].URL, Size: 1, SHA256: goodSHA})
		},
		"no exe": func(f *Feed) { f.App.Files[0].Name = "a.zip" },
		"loopback http without host list": func(f *Feed) {
			f.App.Files[0].URL = "http://127.0.0.1:8080/mogugi_0.7.0.exe"
		},
	}
	for name, mut := range cases {
		f := goodFeed()
		mut(&f)
		if err := f.Validate(); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
	if err := goodFeed().Validate(); err != nil {
		t.Fatalf("good feed rejected: %v", err)
	}
	f := goodFeed()
	f.App.Files[0].URL = "https://cdn.moguforge.com/mogugi/v0.7.0/mogugi_0.7.0.exe"
	if err := f.Validate(); err != nil {
		t.Fatalf("the new host is rejected: %v", err)
	}
}

func TestValidateLoopbackOverride(t *testing.T) {
	f := goodFeed()
	f.App.Files[0].URL = "http://127.0.0.1:8080/mogugi_0.7.0.exe"
	if err := f.validate([]string{"127.0.0.1", "cdn.elden-mogu.com"}); err != nil {
		t.Fatalf("loopback http with override rejected: %v", err)
	}
	f.App.Files[0].URL = "http://evil.example/x.exe"
	if err := f.validate([]string{"evil.example"}); err == nil {
		t.Fatal("non-loopback http accepted")
	}
	f.App.Files[0].URL = "https://other.example/x.exe"
	if err := f.validate([]string{"127.0.0.1"}); err == nil {
		t.Fatal("host outside list accepted")
	}
}

func TestCompareVersions(t *testing.T) {
	rows := []struct {
		a, b string
		sign int
	}{
		{"0.7.0", "0.6.2", 1},
		{"v0.6.10", "0.6.9", 1},
		{"0.6.2", "0.6.2", 0},
		{"garbage", "0.0.1", -1},
		{"0.0.1", "garbage", 1},
		{"dev", "garbage", 0},
		{"0.6.2", "0.7.0", -1},
		{"1.0", "0.0.1", -1},
	}
	for _, r := range rows {
		got := CompareVersions(r.a, r.b)
		if (got > 0) != (r.sign > 0) || (got < 0) != (r.sign < 0) {
			t.Errorf("CompareVersions(%q,%q)=%d want sign %d", r.a, r.b, got, r.sign)
		}
	}
}

func localManifest() Manifest {
	return Manifest{Schema: 1, Source: "tw-v173", BuildVersion: 9, Files: []File{
		{Name: "mabi_tw.sqlite", Size: 5, SHA256: goodSHA},
		{Name: "icons.sqlite", Size: 5, SHA256: strings.Repeat("a", 64)},
	}}
}

func TestDecideAppAndData(t *testing.T) {
	p := Decide(goodFeed(), "0.6.2", localManifest(), nil)
	if p.App == nil || p.App.Version != "0.7.0" {
		t.Fatalf("app = %+v", p.App)
	}
	if len(p.Data) != 1 || p.Data[0].Name != "icons.sqlite" {
		t.Fatalf("data = %+v", p.Data)
	}
	if p.DataSource != "tw-v173" || p.Empty() {
		t.Fatalf("plan = %+v", p)
	}
	if p.DataRelease == nil || p.DataRelease.BuildVersion != goodFeed().Data.BuildVersion || len(p.DataRelease.Files) != 2 {
		t.Fatalf("data release = %+v", p.DataRelease)
	}
	if !Decide(goodFeed(), "0.7.0", Manifest{Files: goodFeed().Data.Files}, nil).Empty() {
		t.Fatal("up to date should be empty")
	}
}

func TestDecideMissingManifest(t *testing.T) {
	p := Decide(goodFeed(), "0.7.0", Manifest{}, os.ErrNotExist)
	if len(p.Data) != 2 {
		t.Fatalf("data = %+v", p.Data)
	}
}

func TestDecideNoDataDowngrade(t *testing.T) {
	m := localManifest()
	m.BuildVersion = 10
	if p := Decide(goodFeed(), "0.7.0", m, nil); len(p.Data) != 0 || p.DataRelease != nil {
		t.Fatalf("downgrade offered: %+v", p)
	}
}

func TestDecideNoDataFromOlderFeed(t *testing.T) {
	// Feed still describes 0.7.0 while the player already runs 0.7.1.
	if p := Decide(goodFeed(), "0.7.1", Manifest{}, os.ErrNotExist); len(p.Data) != 0 || p.DataRelease != nil {
		t.Fatalf("older feed data offered: %+v", p)
	}
}

func TestDecideNilParts(t *testing.T) {
	if !Decide(Feed{Schema: 1}, "0.7.0", Manifest{}, nil).Empty() {
		t.Fatal("nil parts should be empty")
	}
}

func TestReadManifest(t *testing.T) {
	dir := t.TempDir()
	if _, err := ReadManifest(dir); err == nil {
		t.Fatal("missing manifest accepted")
	}
	raw := `{"schema":1,"source":"tw-v173","buildVersion":9,"files":[{"name":"icons.sqlite","size":5,"sha256":"` + goodSHA + `"}]}`
	if err := os.WriteFile(filepath.Join(dir, "manifest.json"), []byte(raw), 0o644); err != nil {
		t.Fatal(err)
	}
	m, err := ReadManifest(dir)
	if err != nil || m.BuildVersion != 9 || len(m.Files) != 1 || m.Files[0].URL != "" {
		t.Fatalf("m=%+v err=%v", m, err)
	}
	out, _ := json.Marshal(m)
	if strings.Contains(string(out), "url") {
		t.Fatalf("url leaked into manifest json: %s", out)
	}
}

func signedPayload(t *testing.T, payload string) (string, []byte) {
	t.Helper()
	pub, priv, _ := ed25519.GenerateKey(nil)
	return hex.EncodeToString(pub), sign(t, priv, []byte(payload))
}

func TestParseSignedRejectsSignedForeignHostAndSchema(t *testing.T) {
	f := goodFeed()
	f.App.Files[0].URL = "https://evil.example/x.exe"
	b, _ := json.Marshal(f)
	pub, raw := signedPayload(t, string(b))
	if _, _, err := ParseSigned(raw, pub, nil); err == nil {
		t.Fatal("foreign host must be rejected")
	}
	g := goodFeed()
	g.Schema = 2
	b, _ = json.Marshal(g)
	pub, raw = signedPayload(t, string(b))
	if _, _, err := ParseSigned(raw, pub, nil); err == nil {
		t.Fatal("schema 2 must be rejected")
	}
}

func TestParseSignedRawBytesSigned(t *testing.T) {
	b, _ := json.Marshal(goodFeed())
	var m map[string]json.RawMessage
	_ = json.Unmarshal(b, &m)
	// data before app, extra whitespace: still verifies over the raw bytes.
	spaced := "{ \"data\" : " + string(m["data"]) + " ,\n \"app\":" + string(m["app"]) + ", \"schema\" : 1 }"
	pubK, priv, _ := ed25519.GenerateKey(nil)
	raw, err := Sign([]byte(spaced), hex.EncodeToString(priv.Seed()))
	if err != nil {
		t.Fatal(err)
	}
	pub := hex.EncodeToString(pubK)
	f, p, err := ParseSigned(raw, pub, nil)
	if err != nil || string(p) != spaced || f.App == nil {
		t.Fatalf("reordered payload: %v", err)
	}
}

func TestValidateRejectsBadVersions(t *testing.T) {
	f := goodFeed()
	f.App.Version = "latest"
	if f.Validate() == nil {
		t.Fatal("bad app version must fail")
	}
}

func TestReadVerifiedManifestDropsBadFiles(t *testing.T) {
	dir := t.TempDir()
	m := Manifest{Schema: 1, Source: "tw-v173", BuildVersion: 9, Files: goodFeed().Data.Files} // sizes 5
	b, _ := json.Marshal(m)
	os.WriteFile(filepath.Join(dir, "manifest.json"), b, 0o644)
	os.WriteFile(filepath.Join(dir, "mabi_tw.sqlite"), []byte("12345"), 0o644)
	os.WriteFile(filepath.Join(dir, "icons.sqlite"), []byte("123"), 0o644) // truncated
	got, err := ReadVerifiedManifest(dir)
	if err != nil || len(got.Files) != 1 || got.Files[0].Name != "mabi_tw.sqlite" {
		t.Fatalf("got %+v, %v", got, err)
	}
	p := Decide(goodFeed(), "0.7.0", got, nil)
	if len(p.Data) != 1 || p.Data[0].Name != "icons.sqlite" {
		t.Fatalf("plan data = %+v", p.Data)
	}
	os.Remove(filepath.Join(dir, "mabi_tw.sqlite"))
	if got, _ = ReadVerifiedManifest(dir); len(got.Files) != 0 {
		t.Fatalf("missing file kept: %+v", got.Files)
	}
}
