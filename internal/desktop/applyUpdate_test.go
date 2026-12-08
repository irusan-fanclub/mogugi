package desktop

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"syscall"
	"testing"
	"time"

	"github.com/irusan-fanclub/mogugi/lib/update"
	"golang.org/x/sys/windows"
)

type swapFixture struct {
	exe, staging, gd string
	plan             update.Plan
}

func sum(b []byte) string { h := sha256.Sum256(b); return hex.EncodeToString(h[:]) }

func writeFile(t *testing.T, p, s string) {
	t.Helper()
	if err := os.WriteFile(p, []byte(s), 0o644); err != nil {
		t.Fatal(err)
	}
}

func readFile(t *testing.T, p string) string {
	t.Helper()
	b, err := os.ReadFile(p)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// newSwapFixture stages a new exe and a new icons.sqlite; mabi_tw.sqlite is unchanged.
func newSwapFixture(t *testing.T, withApp bool) swapFixture {
	dir := t.TempDir()
	f := swapFixture{exe: filepath.Join(dir, "mogugi.exe"), staging: filepath.Join(dir, ".mogugi-update", "staging"), gd: filepath.Join(dir, "gamedata")}
	for _, d := range []string{f.staging, f.gd} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	writeFile(t, f.exe, "old exe")
	writeFile(t, filepath.Join(f.gd, "mabi_tw.sqlite"), "db")
	writeFile(t, filepath.Join(f.gd, "icons.sqlite"), "old icons")
	writeFile(t, filepath.Join(f.gd, "manifest.json"), `{"schema":1,"source":"tw-v172","buildVersion":8,"files":[]}`)
	writeFile(t, filepath.Join(f.staging, "icons.sqlite"), "new icons")
	icons := update.File{Name: "icons.sqlite", URL: "https://cdn.elden-mogu.com/x/icons.sqlite", Size: 9, SHA256: sum([]byte("new icons"))}
	db := update.File{Name: "mabi_tw.sqlite", URL: "https://cdn.elden-mogu.com/x/mabi_tw.sqlite", Size: 2, SHA256: sum([]byte("db"))}
	rel := &update.DataRelease{Source: "tw-v173", BuildVersion: 9, Files: []update.File{db, icons}}
	f.plan = update.Plan{Data: []update.File{icons}, DataSource: rel.Source, DataRelease: rel}
	if withApp {
		writeFile(t, filepath.Join(f.staging, "mogugi_0.7.0.exe"), "new exe")
		f.plan.App = &update.AppRelease{Version: "0.7.0", Files: []update.File{{Name: "mogugi_0.7.0.exe", Size: 7, SHA256: sum([]byte("new exe"))}}}
	}
	return f
}

func TestSwapFilesAppAndData(t *testing.T) {
	f := newSwapFixture(t, true)
	closed := 0
	if _, err := swapFiles(f.exe, f.staging, f.gd, f.plan, func() { closed++ }); err != nil {
		t.Fatal(err)
	}
	if got := readFile(t, f.exe); got != "new exe" {
		t.Fatalf("exe = %q", got)
	}
	if got := readFile(t, f.exe+".old"); got != "old exe" {
		t.Fatalf("exe.old = %q", got)
	}
	if got := readFile(t, filepath.Join(f.gd, "icons.sqlite")); got != "new icons" {
		t.Fatalf("icons = %q", got)
	}
	if closed == 0 {
		t.Fatal("icons handle never closed")
	}
	if _, err := os.Stat(filepath.Join(f.gd, "icons.sqlite.tmp")); !os.IsNotExist(err) {
		t.Fatalf("tmp left behind: %v", err)
	}
	m, err := update.ReadManifest(f.gd)
	if err != nil {
		t.Fatal(err)
	}
	if m.Schema != 1 || m.Source != "tw-v173" || m.BuildVersion != 9 || len(m.Files) != 2 {
		t.Fatalf("manifest = %+v", m)
	}
	if m.Files[1].Name != "icons.sqlite" || m.Files[1].SHA256 != sum([]byte("new icons")) || m.Files[1].Size != 9 {
		t.Fatalf("manifest files = %+v", m.Files)
	}
	var raw map[string]any
	json.Unmarshal([]byte(readFile(t, filepath.Join(f.gd, "manifest.json"))), &raw)
	for _, fl := range raw["files"].([]any) {
		if len(fl.(map[string]any)) != 3 {
			t.Fatalf("manifest file entry not {name,size,sha256}: %v", fl)
		}
	}
}

func TestSwapFilesWithoutApp(t *testing.T) {
	f := newSwapFixture(t, false)
	if _, err := swapFiles(f.exe, f.staging, f.gd, f.plan, func() {}); err != nil {
		t.Fatal(err)
	}
	if got := readFile(t, f.exe); got != "old exe" {
		t.Fatalf("exe = %q", got)
	}
	if _, err := os.Stat(f.exe + ".old"); !os.IsNotExist(err) {
		t.Fatal("update without an app touched the exe")
	}
	if got := readFile(t, filepath.Join(f.gd, "icons.sqlite")); got != "new icons" {
		t.Fatalf("icons = %q", got)
	}
}

func TestSwapFilesRollsBackExe(t *testing.T) {
	f := newSwapFixture(t, true)
	// A regular file where the gamedata dir should be: the data step fails.
	os.RemoveAll(f.gd)
	writeFile(t, f.gd, "not a dir")
	_, err := swapFiles(f.exe, f.staging, f.gd, f.plan, func() {})
	if err == nil || err.Error() != "無法替換遊戲資料" {
		t.Fatalf("err = %v", err)
	}
	if got := readFile(t, f.exe); got != "old exe" {
		t.Fatalf("exe not rolled back: %q", got)
	}
	if _, err := os.Stat(f.exe + ".old"); !os.IsNotExist(err) {
		t.Fatal("exe.old left behind after rollback")
	}
}

// changeDb also stages a new mabi_tw.sqlite, swapped before icons.sqlite.
func (f *swapFixture) changeDb(t *testing.T) {
	writeFile(t, filepath.Join(f.staging, "mabi_tw.sqlite"), "new db")
	db := update.File{Name: "mabi_tw.sqlite", Size: 6, SHA256: sum([]byte("new db"))}
	f.plan.Data = append([]update.File{db}, f.plan.Data...)
	f.plan.DataRelease.Files[0] = db
}

var gamedataNames = []string{"mabi_tw.sqlite", "icons.sqlite", "manifest.json"}

func (f *swapFixture) snapshot(t *testing.T) map[string]string {
	m := map[string]string{}
	for _, n := range gamedataNames {
		m[n] = readFile(t, filepath.Join(f.gd, n))
	}
	return m
}

func (f *swapFixture) assertUnchanged(t *testing.T, before map[string]string) {
	t.Helper()
	for _, n := range gamedataNames {
		if got := readFile(t, filepath.Join(f.gd, n)); got != before[n] {
			t.Fatalf("%s not restored: %q", n, got)
		}
		if _, err := os.Stat(filepath.Join(f.gd, n+".old")); !os.IsNotExist(err) {
			t.Fatalf("%s.old left behind", n)
		}
	}
}

func TestSwapFilesSecondDataFailRestoresAll(t *testing.T) {
	f := newSwapFixture(t, true)
	f.changeDb(t)
	before := f.snapshot(t)
	// icons.sqlite.tmp is a directory, so the second data file cannot be written.
	if err := os.Mkdir(filepath.Join(f.gd, "icons.sqlite.tmp"), 0o755); err != nil {
		t.Fatal(err)
	}
	_, err := swapFiles(f.exe, f.staging, f.gd, f.plan, func() {})
	if err == nil || err.Error() != "無法替換遊戲資料" {
		t.Fatalf("err = %v", err)
	}
	if got := readFile(t, f.exe); got != "old exe" {
		t.Fatalf("exe not rolled back: %q", got)
	}
	f.assertUnchanged(t, before)
}

func TestSwapFilesManifestFailRestoresAll(t *testing.T) {
	f := newSwapFixture(t, true)
	f.changeDb(t)
	before := f.snapshot(t)
	if err := os.Mkdir(filepath.Join(f.gd, "manifest.json.tmp"), 0o755); err != nil {
		t.Fatal(err)
	}
	if _, err := swapFiles(f.exe, f.staging, f.gd, f.plan, func() {}); err == nil {
		t.Fatal("manifest failure not reported")
	}
	if got := readFile(t, f.exe); got != "old exe" {
		t.Fatalf("exe not rolled back: %q", got)
	}
	f.assertUnchanged(t, before)
}

func TestSwapFilesExeRenameFails(t *testing.T) {
	f := newSwapFixture(t, true)
	p, _ := windows.UTF16PtrFromString(f.exe)
	h, err := windows.CreateFile(p, windows.GENERIC_READ, 0, nil, windows.OPEN_EXISTING, windows.FILE_ATTRIBUTE_NORMAL, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer windows.CloseHandle(h)
	if os.Rename(f.exe, f.exe+".probe") == nil {
		t.Skip("exclusive handle does not block rename here")
	}
	_, err = swapFiles(f.exe, f.staging, f.gd, f.plan, func() {})
	if err == nil || err.Error() != "無法寫入 mogugi 資料夾" {
		t.Fatalf("err = %v", err)
	}
	windows.CloseHandle(h)
	if got := readFile(t, f.exe); got != "old exe" {
		t.Fatalf("exe = %q", got)
	}
	if got := readFile(t, filepath.Join(f.gd, "icons.sqlite")); got != "old icons" {
		t.Fatalf("data touched: %q", got)
	}
	if m, _ := update.ReadManifest(f.gd); m.BuildVersion != 8 {
		t.Fatalf("manifest touched: %+v", m)
	}
}

func TestSwapFilesRefusesUnknownDataName(t *testing.T) {
	f := newSwapFixture(t, true)
	writeFile(t, filepath.Join(f.staging, "evil.dll"), "x")
	f.plan.Data = append(f.plan.Data, update.File{Name: "evil.dll", Size: 1, SHA256: sum([]byte("x"))})
	if _, err := swapFiles(f.exe, f.staging, f.gd, f.plan, func() {}); err == nil {
		t.Fatal("unknown data name accepted")
	}
	if got := readFile(t, f.exe); got != "old exe" {
		t.Fatalf("exe changed: %q", got)
	}
	if _, err := os.Stat(filepath.Join(f.gd, "evil.dll")); !os.IsNotExist(err) {
		t.Fatal("unknown file written")
	}
	if got := readFile(t, filepath.Join(f.gd, "icons.sqlite")); got != "old icons" {
		t.Fatalf("data touched: %q", got)
	}
}

func TestApplyAndRelaunchStartFailsRollsBack(t *testing.T) {
	f := newSwapFixture(t, true)
	f.changeDb(t)
	before := f.snapshot(t)
	quit := false
	start := func(exe string, args []string) error { return errors.New("no") }
	err := applyAndRelaunch(f.exe, f.staging, f.gd, f.plan, func() {}, start, func() { quit = true })
	if err == nil || err.Error() != "無法重新啟動 mogugi" || quit {
		t.Fatalf("err = %v quit = %v", err, quit)
	}
	if got := readFile(t, f.exe); got != "old exe" {
		t.Fatalf("exe not rolled back: %q", got)
	}
	f.assertUnchanged(t, before)
}

func TestApplyAndRelaunchStartsAndQuits(t *testing.T) {
	f := newSwapFixture(t, false)
	var gotExe string
	var gotArgs []string
	quit := false
	start := func(exe string, args []string) error { gotExe, gotArgs = exe, args; return nil }
	if err := applyAndRelaunch(f.exe, f.staging, f.gd, f.plan, func() {}, start, func() { quit = true }); err != nil {
		t.Fatal(err)
	}
	if gotExe != f.exe || !quit || len(gotArgs) == 0 || gotArgs[len(gotArgs)-1] != waitPidFlag+strconv.Itoa(os.Getpid()) {
		t.Fatalf("exe=%q args=%q quit=%v", gotExe, gotArgs, quit)
	}
}

func TestRelaunchArgs(t *testing.T) {
	got := relaunchArgs([]string{"--wait-pid=12", "--lan", "x"}, 345)
	if want := []string{"--lan", "x", "--wait-pid=345"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("got %q", got)
	}
	if got := relaunchArgs(nil, 7); !reflect.DeepEqual(got, []string{"--wait-pid=7"}) {
		t.Fatalf("got %q", got)
	}
}

func TestCleanupAfterUpdate(t *testing.T) {
	dir := t.TempDir()
	exe := filepath.Join(dir, "mogugi.exe")
	writeFile(t, exe, "exe")
	writeFile(t, exe+".old", "old")
	os.MkdirAll(filepath.Join(dir, ".mogugi-update", "staging"), 0o755)
	writeFile(t, filepath.Join(dir, ".mogugi-update", "staging", "a"), "a")
	os.MkdirAll(filepath.Join(dir, "update"), 0o755) // a user's own folder, not ours
	writeFile(t, filepath.Join(dir, "update", "foo.txt"), "mine")
	gd := filepath.Join(dir, "gamedata")
	os.MkdirAll(gd, 0o755)
	writeFile(t, filepath.Join(gd, "icons.sqlite"), "i")
	writeFile(t, filepath.Join(gd, "icons.sqlite.old"), "o")
	writeFile(t, filepath.Join(gd, "manifest.json.old"), "o")
	CleanupAfterUpdate(exe, gd)
	if m, _ := filepath.Glob(filepath.Join(gd, "*.old")); len(m) != 0 {
		t.Fatalf("gamedata .old left: %v", m)
	}
	if readFile(t, filepath.Join(gd, "icons.sqlite")) != "i" {
		t.Fatal("live gamedata touched")
	}
	if _, err := os.Stat(exe + ".old"); !os.IsNotExist(err) {
		t.Fatal(".old not removed")
	}
	if readFile(t, filepath.Join(dir, "update", "foo.txt")) != "mine" {
		t.Fatal("user's update/ folder touched")
	}
	if _, err := os.Stat(filepath.Join(dir, ".mogugi-update")); !os.IsNotExist(err) {
		t.Fatal(".mogugi-update not removed")
	}
	if readFile(t, exe) != "exe" {
		t.Fatal("exe touched")
	}
	CleanupAfterUpdate(exe, gd) // nothing left: must not panic
}

func TestSwapFilesRetriesLockedStagedExe(t *testing.T) {
	f := newSwapFixture(t, true)
	h, err := os.Open(filepath.Join(f.staging, "mogugi_0.7.0.exe")) // a scanner holding the new file
	if err != nil {
		t.Fatal(err)
	}
	go func() { time.Sleep(150 * time.Millisecond); h.Close() }()
	if _, err := swapFiles(f.exe, f.staging, f.gd, f.plan, func() {}); err != nil {
		t.Fatalf("locked staged exe not retried: %v", err)
	}
	if got := readFile(t, f.exe); got != "new exe" {
		t.Fatalf("exe = %q", got)
	}
}

func TestSwapFilesCreatesMissingGameDataDir(t *testing.T) {
	f := newSwapFixture(t, false)
	if err := os.RemoveAll(f.gd); err != nil {
		t.Fatal(err)
	}
	if _, err := swapFiles(f.exe, f.staging, f.gd, f.plan, func() {}); err != nil {
		t.Fatalf("missing gamedata dir: %v", err)
	}
	if readFile(t, filepath.Join(f.gd, "icons.sqlite")) != "new icons" {
		t.Fatal("icons not written")
	}
}

func TestSwapFilesLockedExeGivesAntivirusReason(t *testing.T) {
	old := exeRetryDelays
	exeRetryDelays = []time.Duration{time.Millisecond, 2 * time.Millisecond}
	defer func() { exeRetryDelays = old }()
	f := newSwapFixture(t, true)
	h, err := os.Open(filepath.Join(f.staging, "mogugi_0.7.0.exe")) // held for the whole test
	if err != nil {
		t.Fatal(err)
	}
	defer h.Close()
	_, err = swapFiles(f.exe, f.staging, f.gd, f.plan, func() {})
	var ae *applyError
	if !errors.As(err, &ae) || ae.reason != reasonExeLock {
		t.Fatalf("err = %v", err)
	}
	if got := readFile(t, f.exe); got != "old exe" {
		t.Fatalf("exe not restored: %q", got)
	}
}

func TestExeMoveReason(t *testing.T) {
	missing := &os.LinkError{Op: "rename", Err: os.ErrNotExist}
	if got := exeMoveReason(missing); got != reasonExeDir {
		t.Fatalf("missing staged exe: %q", got)
	}
	if got := exeMoveReason(&os.LinkError{Op: "rename", Err: syscall.Errno(32)}); got != reasonExeLock {
		t.Fatalf("sharing violation: %q", got)
	}
}
