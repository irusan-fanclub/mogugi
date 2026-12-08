package update

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const cdnBase = "https://" + defaultHost + "/"

// BuildInput describes one release to turn into a feed.
type BuildInput struct {
	AppVersion, NotesPath, ExePath, GameDataDir string
	Base                                        *Feed
	DataOnly                                    bool
	Now                                         time.Time
}

// Upload maps a local file to its R2 key.
type Upload struct{ Local, Key string }

// KeyFor maps a file URL back to its R2 object key.
func KeyFor(u string) string {
	p, err := url.Parse(u)
	if err != nil {
		return ""
	}
	return strings.TrimPrefix(p.Path, "/")
}

func hashFile(p string) (int64, string, error) {
	f, err := os.Open(p)
	if err != nil {
		return 0, "", err
	}
	defer f.Close()
	h := sha256.New()
	n, err := io.Copy(h, f)
	if err != nil {
		return 0, "", err
	}
	return n, hex.EncodeToString(h.Sum(nil)), nil
}

// BuildFeed assembles an unsigned feed from local release inputs.
func BuildFeed(in BuildInput) (Feed, error) {
	f := Feed{Schema: 1}
	minApp := in.AppVersion
	if in.DataOnly {
		if in.Base == nil || in.Base.App == nil {
			return Feed{}, errors.New("data-only release needs a base feed with an app section")
		}
		app := *in.Base.App
		app.Files = append([]File(nil), app.Files...)
		f.App = &app
		minApp = app.Version
	} else {
		if CompareVersions(in.AppVersion, "0.0.0") < 0 {
			return Feed{}, fmt.Errorf("bad app version %q", in.AppVersion)
		}
		size, sha, err := hashFile(in.ExePath)
		if err != nil {
			return Feed{}, err
		}
		name := "mogugi_" + in.AppVersion + ".exe"
		notes, err := os.ReadFile(in.NotesPath)
		if err != nil {
			return Feed{}, err
		}
		f.App = &AppRelease{
			Version:     in.AppVersion,
			Notes:       strings.TrimSpace(string(notes)),
			PublishedAt: in.Now.UTC().Format(time.RFC3339),
			Files: []File{{
				Name: name, URL: cdnBase + "mogugi/v" + in.AppVersion + "/" + name,
				Size: size, SHA256: sha,
			}},
		}
	}
	m, err := ReadManifest(in.GameDataDir)
	if err != nil {
		return Feed{}, err
	}
	d := &DataRelease{Source: m.Source, BuildVersion: m.BuildVersion, MinApp: minApp}
	for _, mf := range m.Files {
		size, sha, err := hashFile(filepath.Join(in.GameDataDir, mf.Name))
		if err != nil {
			return Feed{}, err
		}
		if size != mf.Size || sha != mf.SHA256 {
			return Feed{}, fmt.Errorf("gamedata %s does not match manifest.json", mf.Name)
		}
		d.Files = append(d.Files, File{
			Name: mf.Name, URL: cdnBase + "mogugi-data/" + sha[:16] + "/" + mf.Name,
			Size: size, SHA256: sha,
		})
	}
	f.Data = d
	if err := f.Validate(); err != nil {
		return Feed{}, err
	}
	return f, nil
}

// MarshalPayload serialises the feed once; sign exactly these bytes.
func MarshalPayload(f Feed) ([]byte, error) { return json.Marshal(f) }

// Sign returns the signed {"payload":...,"sig":...} file for payload.
func Sign(payload []byte, seedHex string) ([]byte, error) {
	seed, err := hex.DecodeString(strings.TrimSpace(seedHex))
	if err != nil || len(seed) != ed25519.SeedSize {
		return nil, errors.New("bad signing seed")
	}
	sig := ed25519.Sign(ed25519.NewKeyFromSeed(seed), payload)
	out := append([]byte(`{"payload":`), payload...)
	out = append(out, `,"sig":"`...)
	out = append(out, base64.RawURLEncoding.EncodeToString(sig)...)
	return append(out, `"}`...), nil
}

// CheckNoDowngrade refuses a feed older than the live one.
func CheckNoDowngrade(live, next Feed) error {
	if live.App != nil {
		if next.App == nil || CompareVersions(next.App.Version, live.App.Version) < 0 {
			return fmt.Errorf("app version would go backwards (live %s)", live.App.Version)
		}
	}
	if live.Data != nil && next.Data != nil && next.Data.BuildVersion < live.Data.BuildVersion {
		return fmt.Errorf("data buildVersion %d is lower than live %d", next.Data.BuildVersion, live.Data.BuildVersion)
	}
	return nil
}

// VerifyFiles checks every feed file under dir and lists the uploads.
// Exes live at the root; data files under gamedata/, falling back to the root.
// An app file absent from dir is fine if live lists the identical file.
func VerifyFiles(f Feed, dir string, live *Feed) ([]Upload, error) {
	var ups []Upload
	check := func(fl File, exe bool) error {
		if filepath.Base(fl.Name) != fl.Name {
			return fmt.Errorf("%s: bad file name", fl.Name)
		}
		cands := []string{filepath.Join(dir, "gamedata", fl.Name), filepath.Join(dir, fl.Name)}
		if exe {
			cands[0], cands[1] = cands[1], cands[0]
		}
		for _, p := range cands {
			size, sha, err := hashFile(p)
			if err != nil {
				continue
			}
			if size != fl.Size || sha != fl.SHA256 {
				return fmt.Errorf("%s: size or sha256 differs from feed", p)
			}
			ups = append(ups, Upload{Local: p, Key: KeyFor(fl.URL)})
			return nil
		}
		if exe && live != nil && live.App != nil {
			for _, lf := range live.App.Files {
				if lf == fl {
					return nil
				}
			}
		}
		return fmt.Errorf("%s: not found under %s", fl.Name, dir)
	}
	if f.App != nil {
		for _, fl := range f.App.Files {
			if err := check(fl, strings.HasSuffix(strings.ToLower(fl.Name), ".exe")); err != nil {
				return nil, err
			}
		}
	}
	if f.Data != nil {
		for _, fl := range f.Data.Files {
			if err := check(fl, false); err != nil {
				return nil, err
			}
		}
	}
	return ups, nil
}
