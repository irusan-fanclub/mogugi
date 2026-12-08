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
	reasonData     = "無法替換遊戲資料"
	reasonRelaunch = "無法重新啟動 mogugi"
	reasonBadPlan  = "更新內容不正確"
)

func fail(reason string, err error) error { return &applyError{reason, err} }

// renameRetry renames, retrying briefly while a reader still holds dst.
func renameRetry(src, dst string) error {
	var err error
	for i := 0; i < 5; i++ {
		if err = os.Rename(src, dst); err == nil {
			return nil
		}
		time.Sleep(100 * time.Millisecond)
	}
	return err
}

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

// swapFiles replaces the exe (old one kept as .old) and the changed gamedata,
// writing manifest.json last. Any failure after the exe rename restores it.
func swapFiles(exePath, stagingDir, gameDataDir string, plan update.Plan, closeIcons func()) (err error) {
	exeName, err := checkPlan(stagingDir, plan)
	if err != nil {
		return fail(reasonBadPlan, err)
	}
	if exeName != "" {
		if err := os.Rename(exePath, exePath+".old"); err != nil {
			return fail(reasonExeDir, err)
		}
		defer func() {
			if err != nil {
				restoreExe(exePath)
			}
		}()
		if err := os.Rename(filepath.Join(stagingDir, exeName), exePath); err != nil {
			return fail(reasonExeDir, err)
		}
	}
	if len(plan.Data) == 0 {
		return nil
	}
	closeIcons()
	for _, f := range plan.Data {
		closeIcons()
		if err := replaceFile(filepath.Join(gameDataDir, f.Name), func(w io.Writer) error {
			src, err := os.Open(filepath.Join(stagingDir, f.Name))
			if err != nil {
				return err
			}
			defer src.Close()
			_, err = io.Copy(w, src)
			return err
		}); err != nil {
			return fail(reasonData, err)
		}
	}
	if err := writeManifest(gameDataDir, plan.DataRelease); err != nil {
		return fail(reasonData, err)
	}
	return nil
}

// restoreExe puts exe.old back over whatever is at exePath.
func restoreExe(exePath string) {
	if err := renameRetry(exePath+".old", exePath); err != nil {
		logger.Printf("update rollback: %v", err)
	}
}

// replaceFile writes dst via dst.tmp and a rename over it.
func replaceFile(dst string, fill func(io.Writer) error) error {
	tmp := dst + ".tmp"
	out, err := os.Create(tmp)
	if err != nil {
		return err
	}
	err = fill(out)
	if cerr := out.Close(); err == nil {
		err = cerr
	}
	if err == nil {
		err = renameRetry(tmp, dst)
	}
	if err != nil {
		os.Remove(tmp)
	}
	return err
}

// writeManifest writes build-data's shape: every file of the release, no urls.
func writeManifest(dir string, rel *update.DataRelease) error {
	m := update.Manifest{Schema: 1, Source: rel.Source, BuildVersion: rel.BuildVersion}
	for _, f := range rel.Files {
		m.Files = append(m.Files, update.File{Name: f.Name, Size: f.Size, SHA256: f.SHA256})
	}
	b, err := json.MarshalIndent(m, "", "  ")
	if err != nil {
		return err
	}
	return replaceFile(filepath.Join(dir, "manifest.json"), func(w io.Writer) error {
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
	if err := swapFiles(exePath, stagingDir, gameDataDir, plan, closeIcons); err != nil {
		logger.Printf("update apply: %v", fmt.Errorf("%s: %w", err.Error(), errors.Unwrap(err)))
		return err
	}
	if err := start(exePath, relaunchArgs(os.Args[1:], os.Getpid())); err != nil {
		logger.Printf("update relaunch: %v", err)
		if plan.App != nil {
			restoreExe(exePath)
		}
		return fail(reasonRelaunch, err)
	}
	logger.Printf("update applied, relaunching")
	quit()
	return nil
}

// CleanupAfterUpdate removes exe.old and the update dir left by a previous update.
func CleanupAfterUpdate(exePath string) {
	if err := os.Remove(exePath + ".old"); err != nil && !os.IsNotExist(err) {
		logger.Printf("update cleanup: %v", err)
	}
	if err := os.RemoveAll(filepath.Join(filepath.Dir(exePath), "update")); err != nil {
		logger.Printf("update cleanup: %v", err)
	}
}
