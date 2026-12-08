package update

import (
	"archive/zip"
	"io"
	"os"
	"path/filepath"
	"testing"
)

// Mirrors release.ps1: mogugi_X.exe at the zip root, gamedata/ beside it.
func TestVerifyFilesOnReleaseZipLayout(t *testing.T) {
	in, _, _ := fixture(t)
	f, err := BuildFeed(in)
	if err != nil {
		t.Fatal(err)
	}
	zp := filepath.Join(t.TempDir(), "mogugi_0.7.0.zip")
	zf, err := os.Create(zp)
	if err != nil {
		t.Fatal(err)
	}
	zw := zip.NewWriter(zf)
	add := func(name, src string) {
		b, err := os.ReadFile(src)
		if err != nil {
			t.Fatal(err)
		}
		w, err := zw.Create(name) // forward slashes, as Compress-Archive writes
		if err != nil {
			t.Fatal(err)
		}
		if _, err := w.Write(b); err != nil {
			t.Fatal(err)
		}
	}
	add("mogugi_0.7.0.exe", in.ExePath)
	for _, n := range []string{"manifest.json", "mabi_tw.sqlite", "icons.sqlite"} {
		add("gamedata/"+n, filepath.Join(in.GameDataDir, n))
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	zf.Close()

	out := t.TempDir()
	r, err := zip.OpenReader(zp)
	if err != nil {
		t.Fatal(err)
	}
	defer r.Close()
	for _, e := range r.File {
		dst := filepath.Join(out, filepath.FromSlash(e.Name))
		if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
			t.Fatal(err)
		}
		rc, _ := e.Open()
		b, _ := io.ReadAll(rc)
		rc.Close()
		if err := os.WriteFile(dst, b, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	ups, err := VerifyFiles(f, out)
	if err != nil {
		t.Fatal(err)
	}
	if len(ups) != 3 {
		t.Fatalf("want 3 uploads, got %v", ups)
	}
}
