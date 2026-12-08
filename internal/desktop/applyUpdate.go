package desktop

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/irusan-fanclub/mogugi/internal/app"
	"github.com/irusan-fanclub/mogugi/lib/update"
	"golang.org/x/sys/windows"
)

// swappableData is the only gamedata a signed feed may replace (ruling E).
var swappableData = map[string]bool{"mabi_tw.sqlite": true, "icons.sqlite": true}

// applyError carries a short user-facing reason; the cause goes to the log.
type applyError struct {
	reason string
	err    error
}

func (e *applyError) Error() string { return e.reason }
func (e *applyError) Unwrap() error { return e.err }

const (
	reasonExeDir   = "無法寫入 mogugi 資料夾"
	reasonExeLock  = "新版程式被防毒軟體暫時鎖住，請稍後再試"
	reasonData     = "無法替換遊戲資料"
	reasonRelaunch = "無法重新啟動 mogugi"
	reasonBadPlan  = "更新內容不正確"
)

// exeMoveReason blames a scanner only for Windows ERROR_SHARING_VIOLATION (32)
// or ERROR_ACCESS_DENIED (5); anything else is a folder problem.
func exeMoveReason(err error) string {
	if errors.Is(err, syscall.Errno(32)) || errors.Is(err, syscall.Errno(5)) {
		return reasonExeLock
	}
	return reasonExeDir
}

func fail(reason string, err error) error { return &applyError{reason, err} }

// renameRetry renames, retrying briefly while a reader still holds a file;
// before runs ahead of every attempt (it re-closes icons.sqlite).
func renameRetry(src, dst string, before func()) error {
	return renameRetryWith(src, dst, before, dataRetryDelays)
}

// dataRetryDelays is the short schedule for data files; exeRetryDelays waits
// about 5 s in total because a scanner may hold the fresh exe that long.
var (
	dataRetryDelays = []time.Duration{100 * time.Millisecond, 100 * time.Millisecond, 100 * time.Millisecond, 100 * time.Millisecond}
	exeRetryDelays  = []time.Duration{100 * time.Millisecond, 200 * time.Millisecond, 400 * time.Millisecond, 800 * time.Millisecond,
		time.Second, time.Second, time.Second, 500 * time.Millisecond}
)

func renameRetryWith(src, dst string, before func(), delays []time.Duration) error {
	var err error
	for i := 0; i <= len(delays); i++ {
		if i > 0 {
			time.Sleep(delays[i-1])
		}
		before()
		if err = os.Rename(src, dst); err == nil {
			return nil
		}
	}
	return err
}

func noop() {}

// stagedExe returns the plan's single exe name; anything else in App is refused.
func stagedExe(plan update.Plan) (string, error) {
	if plan.App == nil {
		return "", nil
	}
	if len(plan.App.Files) != 1 || !strings.HasSuffix(strings.ToLower(plan.App.Files[0].Name), ".exe") {
		return "", errors.New("app files must be exactly one exe")
	}
	return plan.App.Files[0].Name, nil
}

// checkPlan refuses a plan before anything changes on disk.
func checkPlan(stagingDir string, plan update.Plan) (string, error) {
	exeName, err := stagedExe(plan)
	if err != nil {
		return "", err
	}
	names := []string{}
	if exeName != "" {
		names = append(names, exeName)
	}
	for _, f := range plan.Data {
		if !swappableData[f.Name] {
			return "", fmt.Errorf("data file %q is not swappable", f.Name)
		}
		names = append(names, f.Name)
	}
	if len(plan.Data) > 0 && plan.DataRelease == nil {
		return "", errors.New("data plan without its release")
	}
	for _, n := range names {
		if _, err := os.Stat(filepath.Join(stagingDir, n)); err != nil {
			return "", err
		}
	}
	return exeName, nil
}

// swapped records what swapFiles changed, so it can be undone.
type swapped struct {
	exePath string
	exe     bool
	data    []swappedFile
}

type swappedFile struct {
	dst    string
	hadOld bool
}

// rollback undoes the data swaps in reverse order, then the exe.
func (s *swapped) rollback(closeIcons func()) {
	for i := len(s.data) - 1; i >= 0; i-- {
		d := s.data[i]
		var err error
		if d.hadOld {
			err = renameRetry(d.dst+".old", d.dst, closeIcons)
		} else {
			err = os.Remove(d.dst)
		}
		if err != nil {
			logger.Printf("update rollback %s: %v", d.dst, err)
		}
	}
	s.data = nil
	if s.exe {
		restoreExe(s.exePath)
		s.exe = false
	}
}

// swapFiles replaces the exe (old one kept as .old) and the changed gamedata
// (old ones kept as .old), manifest.json last. On failure it undoes everything.
func swapFiles(exePath, stagingDir, gameDataDir string, plan update.Plan, closeIcons func()) (*swapped, error) {
	exeName, err := checkPlan(stagingDir, plan)
	if err != nil {
		return nil, fail(reasonBadPlan, err)
	}
	sw := &swapped{exePath: exePath}
	if exeName != "" {
		if err := os.Rename(exePath, exePath+".old"); err != nil {
			return nil, fail(reasonExeDir, err)
		}
		sw.exe = true
		if err := renameRetryWith(filepath.Join(stagingDir, exeName), exePath, noop, exeRetryDelays); err != nil {
			sw.rollback(closeIcons)
			return nil, fail(exeMoveReason(err), err)
		}
	}
	if len(plan.Data) == 0 {
		return sw, nil
	}
	if err := os.MkdirAll(gameDataDir, 0o755); err != nil {
		sw.rollback(closeIcons)
		return nil, fail(reasonData, err)
	}
	closeIcons()
	for _, f := range plan.Data {
		src := filepath.Join(stagingDir, f.Name)
		if err := sw.replace(filepath.Join(gameDataDir, f.Name), closeIcons, func(w io.Writer) error {
			in, err := os.Open(src)
			if err != nil {
				return err
			}
			defer in.Close()
			_, err = io.Copy(w, in)
			return err
		}); err != nil {
			sw.rollback(closeIcons)
			return nil, fail(reasonData, err)
		}
	}
	if err := writeManifest(sw, gameDataDir, plan.DataRelease); err != nil {
		sw.rollback(closeIcons)
		return nil, fail(reasonData, err)
	}
	return sw, nil
}

// restoreExe puts exe.old back over whatever is at exePath.
func restoreExe(exePath string) {
	if err := renameRetry(exePath+".old", exePath, noop); err != nil {
		logger.Printf("update rollback: restore %s: %v", exePath+".old", err)
	}
}

// replace writes dst.tmp, moves dst to dst.old, then dst.tmp to dst.
func (s *swapped) replace(dst string, closeIcons func(), fill func(io.Writer) error) error {
	tmp := dst + ".tmp"
	out, err := os.Create(tmp)
	if err != nil {
		return err
	}
	err = fill(out)
	if cerr := out.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		os.Remove(tmp)
		return err
	}
	_, statErr := os.Stat(dst)
	hadOld := statErr == nil
	if hadOld {
		if err := renameRetry(dst, dst+".old", closeIcons); err != nil {
			os.Remove(tmp)
			return err
		}
	}
	if err := renameRetry(tmp, dst, closeIcons); err != nil {
		os.Remove(tmp)
		if hadOld {
			renameRetry(dst+".old", dst, closeIcons)
		}
		return err
	}
	s.data = append(s.data, swappedFile{dst, hadOld})
	return nil
}

// writeManifest writes build-data's shape: every file of the release, no urls.
func writeManifest(sw *swapped, dir string, rel *update.DataRelease) error {
	m := update.Manifest{Schema: 1, Source: rel.Source, BuildVersion: rel.BuildVersion}
	for _, f := range rel.Files {
		m.Files = append(m.Files, update.File{Name: f.Name, Size: f.Size, SHA256: f.SHA256})
	}
	b, err := json.MarshalIndent(m, "", "  ")
	if err != nil {
		return err
	}
	return sw.replace(filepath.Join(dir, "manifest.json"), noop, func(w io.Writer) error {
		_, err := w.Write(append(b, '\n'))
		return err
	})
}

// relaunchArgs keeps the original args, replacing any --wait-pid with ours.
func relaunchArgs(args []string, pid int) []string {
	out := []string{}
	for _, a := range args {
		if !strings.HasPrefix(a, waitPidFlag) {
			out = append(out, a)
		}
	}
	return append(out, waitPidFlag+strconv.Itoa(pid))
}

// startDetached starts exe from its own dir, detached; it inherits elevation.
func startDetached(exe string, args []string) error {
	cmd := exec.Command(exe, args...)
	cmd.Dir = filepath.Dir(exe)
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: windows.DETACHED_PROCESS | windows.CREATE_NEW_PROCESS_GROUP}
	if err := cmd.Start(); err != nil {
		return err
	}
	return cmd.Process.Release()
}

// applyAndRelaunch swaps the files, starts the new process and quits.
func applyAndRelaunch(exePath, stagingDir, gameDataDir string, plan update.Plan, closeIcons func(),
	start func(string, []string) error, quit func()) error {
	sw, err := swapFiles(exePath, stagingDir, gameDataDir, plan, closeIcons)
	if err != nil {
		logger.Printf("update apply: %v", fmt.Errorf("%s: %w", err.Error(), errors.Unwrap(err)))
		return err
	}
	if err := start(exePath, relaunchArgs(os.Args[1:], os.Getpid())); err != nil {
		logger.Printf("update relaunch: %v", err)
		sw.rollback(closeIcons)
		return fail(reasonRelaunch, err)
	}
	logger.Printf("update applied, relaunching")
	quit()
	return nil
}

// CleanupAfterUpdate removes exe.old, gamedata/*.old and the scratch dir
// left by a previous update.
func CleanupAfterUpdate(exePath, gameDataDir string) {
	olds, _ := filepath.Glob(filepath.Join(gameDataDir, "*.old"))
	for _, p := range olds {
		if err := os.Remove(p); err != nil {
			logger.Printf("update cleanup: %v", err)
		}
	}
	if err := os.Remove(exePath + ".old"); err != nil && !os.IsNotExist(err) {
		logger.Printf("update cleanup: %v", err)
	}
	if err := os.RemoveAll(filepath.Join(filepath.Dir(exePath), app.UpdateWorkDirName)); err != nil {
		logger.Printf("update cleanup: %v", err)
	}
}
