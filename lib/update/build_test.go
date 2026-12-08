package update

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/hex"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func sum(b []byte) string { h := sha256.Sum256(b); return hex.EncodeToString(h[:]) }

func writeFile(t *testing.T, p string, b []byte) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, b, 0o644); err != nil {
		t.Fatal(err)
	}
}

// fixture makes a gamedata dir (manifest + 2 files) and an exe.
func fixture(t *testing.T) (BuildInput, []byte, []byte) {
	t.Helper()
	dir := t.TempDir()
	gd := filepath.Join(dir, "gamedata")
	a, b := []byte("aaaa-data"), []byte("bbbbbb-icons")
	writeFile(t, filepath.Join(gd, "mabi_tw.sqlite"), a)
	writeFile(t, filepath.Join(gd, "icons.sqlite"), b)
	m := `{"schema":1,"source":"tw-v173","buildVersion":9,"files":[` +
		`{"name":"mabi_tw.sqlite","size":9,"sha256":"` + sum(a) + `"},` +
		`{"name":"icons.sqlite","size":12,"sha256":"` + sum(b) + `"}]}`
	writeFile(t, filepath.Join(gd, "manifest.json"), []byte(m))
	exe := []byte("MZ-fake-exe")
	writeFile(t, filepath.Join(dir, "mogugi.exe"), exe)
	notes := filepath.Join(dir, "notes.md")
	writeFile(t, notes, []byte("hello notes\n"))
	return BuildInput{
		AppVersion: "0.7.0", NotesPath: notes, ExePath: filepath.Join(dir, "mogugi.exe"),
		GameDataDir: gd, Now: time.Date(2026, 12, 8, 1, 2, 3, 0, time.UTC),
	}, a, b
}

func TestBuildFeedKeys(t *testing.T) {
	in, a, _ := fixture(t)
	f, err := BuildFeed(in)
	if err != nil {
		t.Fatal(err)
	}
	if err := f.Validate(); err != nil {
		t.Fatal(err)
	}
	e := f.App.Files[0]
	if e.Name != "mogugi_0.7.0.exe" || e.URL != "https://cdn.elden-mogu.com/mogugi/v0.7.0/mogugi_0.7.0.exe" ||
		e.Size != 11 || e.SHA256 != sum([]byte("MZ-fake-exe")) {
		t.Fatalf("bad exe file %+v", e)
	}
	if f.App.Notes != "hello notes" || f.App.PublishedAt != "2026-12-08T01:02:03Z" {
		t.Fatalf("bad app meta %+v", f.App)
	}
	d := f.Data
	if d.Source != "tw-v173" || d.BuildVersion != 9 || d.MinApp != "0.7.0" || len(d.Files) != 2 {
		t.Fatalf("bad data %+v", d)
	}
	want := "https://cdn.elden-mogu.com/mogugi-data/" + sum(a)[:16] + "/mabi_tw.sqlite"
	if d.Files[0].URL != want || d.Files[0].Size != 9 {
		t.Fatalf("bad data file %+v want %s", d.Files[0], want)
	}
	if KeyFor(want) != "mogugi-data/"+sum(a)[:16]+"/mabi_tw.sqlite" {
		t.Fatal("KeyFor")
	}
}

func TestBuildFeedDataOnlyKeepsApp(t *testing.T) {
	in, _, _ := fixture(t)
	base, err := BuildFeed(in)
	if err != nil {
		t.Fatal(err)
	}
	in2 := in
	in2.AppVersion, in2.ExePath, in2.NotesPath = "", "", ""
	in2.DataOnly, in2.Base = true, &base
	f, err := BuildFeed(in2)
	if err != nil {
		t.Fatal(err)
	}
	if f.App == nil || f.App.Version != "0.7.0" || f.App.Files[0] != base.App.Files[0] || f.App.Notes != base.App.Notes {
		t.Fatalf("app not kept: %+v", f.App)
	}
	if f.Data.MinApp != "0.7.0" {
		t.Fatalf("minApp %q", f.Data.MinApp)
	}
	in2.Base = nil
	if _, err := BuildFeed(in2); err == nil {
		t.Fatal("data-only without base must fail")
	}
}

func TestSignRoundTrip(t *testing.T) {
	pub, priv, _ := ed25519.GenerateKey(nil)
	seed := hex.EncodeToString(priv.Seed())
	in, _, _ := fixture(t)
	f, _ := BuildFeed(in)
	payload, err := MarshalPayload(f)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := Sign(payload, seed)
	if err != nil {
		t.Fatal(err)
	}
	pubHex := hex.EncodeToString(pub)
	got, p, err := ParseSigned(raw, pubHex, nil)
	if err != nil || string(p) != string(payload) || got.App.Version != "0.7.0" {
		t.Fatalf("roundtrip: %v", err)
	}
	bad := []byte(strings.Replace(string(raw), "0.7.0", "0.7.1", 1))
	if _, _, err := ParseSigned(bad, pubHex, nil); err == nil {
		t.Fatal("tampered must fail")
	}
	if _, err := Sign(payload, "zz"); err == nil {
		t.Fatal("bad seed must fail")
	}
}

func TestBuildFeedRejectsManifestMismatch(t *testing.T) {
	in, _, _ := fixture(t)
	writeFile(t, filepath.Join(in.GameDataDir, "icons.sqlite"), []byte("tampered-icons"))
	if _, err := BuildFeed(in); err == nil {
		t.Fatal("sha/size mismatch must fail")
	}
	in, _, _ = fixture(t)
	os.Remove(filepath.Join(in.GameDataDir, "icons.sqlite"))
	if _, err := BuildFeed(in); err == nil {
		t.Fatal("missing file must fail")
	}
}

func feedWith(app string, build int) Feed {
	f := goodFeed()
	f.App.Version = app
	f.Data.BuildVersion = build
	return f
}

func TestVerifyRefusesDowngrade(t *testing.T) {
	live := feedWith("0.7.0", 10)
	if err := CheckNoDowngrade(live, feedWith("0.6.9", 10)); err == nil {
		t.Fatal("app downgrade must fail")
	}
	if err := CheckNoDowngrade(live, feedWith("0.7.0", 9)); err == nil {
		t.Fatal("data downgrade must fail")
	}
	if err := CheckNoDowngrade(feedWith("0.7.0", 9), feedWith("0.7.0", 10)); err != nil {
		t.Fatalf("data-only release: %v", err)
	}
	if err := CheckNoDowngrade(live, feedWith("0.7.0", 10)); err != nil {
		t.Fatalf("identical: %v", err)
	}
}

func TestVerifyMissingOrWrongFile(t *testing.T) {
	in, _, _ := fixture(t)
	f, _ := BuildFeed(in)
	dir := t.TempDir()
	writeFile(t, filepath.Join(dir, "mogugi_0.7.0.exe"), []byte("MZ-fake-exe"))
	writeFile(t, filepath.Join(dir, "gamedata", "mabi_tw.sqlite"), []byte("aaaa-data"))
	if _, err := VerifyFiles(f, dir, nil); err == nil {
		t.Fatal("missing icons must fail")
	}
	writeFile(t, filepath.Join(dir, "icons.sqlite"), []byte("bbbbbb-icons")) // root fallback
	ups, err := VerifyFiles(f, dir, nil)
	if err != nil || len(ups) != 3 {
		t.Fatalf("ok case: %v %v", ups, err)
	}
	if ups[0].Key != "mogugi/v0.7.0/mogugi_0.7.0.exe" {
		t.Fatalf("key %q", ups[0].Key)
	}
	writeFile(t, filepath.Join(dir, "gamedata", "mabi_tw.sqlite"), []byte("aaaa-DATA"))
	if _, err := VerifyFiles(f, dir, nil); err == nil {
		t.Fatal("wrong sha must fail")
	}
	writeFile(t, filepath.Join(dir, "gamedata", "mabi_tw.sqlite"), []byte("aaaa-data-longer"))
	if _, err := VerifyFiles(f, dir, nil); err == nil {
		t.Fatal("wrong size must fail")
	}
}

func TestVerifyDataOnlyUsesLiveApp(t *testing.T) {
	in, _, _ := fixture(t)
	live, _ := BuildFeed(in)
	in.DataOnly, in.Base = true, &live
	f, err := BuildFeed(in)
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	writeFile(t, filepath.Join(dir, "gamedata", "mabi_tw.sqlite"), []byte("aaaa-data"))
	writeFile(t, filepath.Join(dir, "gamedata", "icons.sqlite"), []byte("bbbbbb-icons"))
	ups, err := VerifyFiles(f, dir, &live)
	if err != nil || len(ups) != 2 {
		t.Fatalf("want 2 data uploads: %v %v", ups, err)
	}
	if _, err := VerifyFiles(f, dir, nil); err == nil {
		t.Fatal("no live feed must fail")
	}
	other := live
	app := *live.App
	app.Files = []File{app.Files[0]}
	app.Files[0].SHA256 = strings.Repeat("c", 64)
	other.App = &app
	if _, err := VerifyFiles(f, dir, &other); err == nil {
		t.Fatal("different live exe must fail")
	}
}

func TestVerifyRejectsPathName(t *testing.T) {
	f := goodFeed()
	f.Data.Files[0].Name = "sub/x.sqlite"
	if _, err := VerifyFiles(f, t.TempDir(), nil); err == nil {
		t.Fatal("path name must fail")
	}
}
