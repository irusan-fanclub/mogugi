// Package update defines the signed update feed and the update decision.
package update

import (
	"crypto/ed25519"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

const (
	feedMaxBytes = 64 << 10
	// Feeds are built with this host: versions up to v0.8.0 allow no other.
	defaultHost = "cdn.elden-mogu.com"
)

// DefaultHosts are the hosts files may come from; both serve the same bucket.
var DefaultHosts = []string{"cdn.moguforge.com", defaultHost}

// File is one downloadable file; URL is empty in a local manifest.
type File struct {
	Name   string `json:"name"`
	URL    string `json:"url,omitempty"`
	Size   int64  `json:"size"`
	SHA256 string `json:"sha256"`
}

type AppRelease struct {
	Version     string `json:"version"`
	Notes       string `json:"notes,omitempty"`
	PublishedAt string `json:"publishedAt,omitempty"`
	Files       []File `json:"files"`
}

type DataRelease struct {
	Source       string `json:"source"`
	BuildVersion int    `json:"buildVersion"`
	Files        []File `json:"files"`
}

type Feed struct {
	Schema int          `json:"schema"`
	App    *AppRelease  `json:"app,omitempty"`
	Data   *DataRelease `json:"data,omitempty"`
}

// ParseSigned verifies {"payload":{...},"sig":"..."} over the raw payload
// bytes before decoding anything, and returns the feed and those bytes.
// A nil hosts means DefaultHosts.
func ParseSigned(raw []byte, pubHex string, hosts []string) (Feed, []byte, error) {
	var f Feed
	if len(raw) > feedMaxBytes {
		return f, nil, errors.New("feed: too large")
	}
	pub, err := hex.DecodeString(pubHex)
	if err != nil || len(pub) != ed25519.PublicKeySize {
		return f, nil, errors.New("feed: bad public key")
	}
	var outer struct {
		Payload json.RawMessage `json:"payload"`
		Sig     string          `json:"sig"`
	}
	if err := json.Unmarshal(raw, &outer); err != nil {
		return f, nil, errors.New("feed: malformed")
	}
	if len(outer.Payload) == 0 || outer.Sig == "" {
		return f, nil, errors.New("feed: missing payload or sig")
	}
	sig, err := base64.RawURLEncoding.DecodeString(outer.Sig)
	if err != nil || len(sig) != ed25519.SignatureSize {
		return f, nil, errors.New("feed: bad signature encoding")
	}
	payload := []byte(outer.Payload)
	if !ed25519.Verify(pub, payload, sig) {
		return f, nil, errors.New("feed: signature mismatch")
	}
	if err := json.Unmarshal(payload, &f); err != nil {
		return Feed{}, nil, errors.New("feed: malformed payload")
	}
	if err := f.validate(hosts); err != nil {
		return Feed{}, nil, err
	}
	return f, payload, nil
}

// Validate checks the feed against the default CDN host.
func (f Feed) Validate() error { return f.validate(nil) }

func (f Feed) validate(hosts []string) error {
	if f.Schema != 1 {
		return fmt.Errorf("feed: unsupported schema %d", f.Schema)
	}
	if hosts == nil {
		hosts = DefaultHosts
	}
	if f.App != nil {
		if _, ok := parseVersion(f.App.Version); !ok {
			return fmt.Errorf("feed: bad app version %q", f.App.Version)
		}
		if err := validateFiles(f.App.Files, hosts); err != nil {
			return err
		}
		exes := 0
		for _, fl := range f.App.Files {
			if strings.HasSuffix(strings.ToLower(fl.Name), ".exe") {
				exes++
			}
		}
		if exes != 1 {
			return fmt.Errorf("feed: app needs exactly one .exe, got %d", exes)
		}
	}
	if f.Data != nil {
		if err := validateFiles(f.Data.Files, hosts); err != nil {
			return err
		}
	}
	return nil
}

func validateFiles(files []File, hosts []string) error {
	for _, fl := range files {
		if err := validateFile(fl, hosts); err != nil {
			return fmt.Errorf("feed: %s: %w", fl.Name, err)
		}
	}
	return nil
}

func validateFile(fl File, hosts []string) error {
	n := fl.Name
	if n == "" || n == "." || n == ".." || strings.ContainsAny(n, `/\:`) || strings.Contains(n, "..") {
		return errors.New("bad name")
	}
	if fl.Size <= 0 {
		return errors.New("bad size")
	}
	if !isLowerHex64(fl.SHA256) {
		return errors.New("bad sha256")
	}
	u, err := url.Parse(fl.URL)
	if err != nil || u.User != nil || u.Host == "" {
		return errors.New("bad url")
	}
	host := u.Hostname()
	allowed := false
	for _, h := range hosts {
		if strings.EqualFold(h, host) {
			allowed = true
		}
	}
	if !allowed {
		return errors.New("host not allowed")
	}
	switch u.Scheme {
	case "https":
	case "http":
		if !isLoopback(host) {
			return errors.New("http only allowed for loopback")
		}
	default:
		return errors.New("bad url scheme")
	}
	return nil
}

func isLoopback(h string) bool {
	return h == "127.0.0.1" || h == "::1" || strings.EqualFold(h, "localhost")
}

func isLowerHex64(s string) bool {
	if len(s) != 64 {
		return false
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		if !(c >= '0' && c <= '9' || c >= 'a' && c <= 'f') {
			return false
		}
	}
	return true
}

// Manifest mirrors bin/gamedata/manifest.json.
type Manifest struct {
	Schema       int    `json:"schema"`
	Source       string `json:"source"`
	BuildVersion int    `json:"buildVersion"`
	Files        []File `json:"files"`
}

// ReadManifest reads manifest.json from the gamedata directory.
func ReadManifest(dir string) (Manifest, error) {
	var m Manifest
	b, err := os.ReadFile(filepath.Join(dir, "manifest.json"))
	if err != nil {
		return m, err
	}
	if err := json.Unmarshal(b, &m); err != nil {
		return Manifest{}, err
	}
	return m, nil
}

// ReadVerifiedManifest is ReadManifest minus entries whose file is missing or
// has a different size on disk, so Decide offers them again. Size only, no hashing.
func ReadVerifiedManifest(dir string) (Manifest, error) {
	m, err := ReadManifest(dir)
	if err != nil {
		return m, err
	}
	kept := m.Files[:0:0]
	for _, f := range m.Files {
		if st, err := os.Stat(filepath.Join(dir, filepath.Base(f.Name))); err == nil && st.Size() == f.Size {
			kept = append(kept, f)
		}
	}
	m.Files = kept
	return m, nil
}

// Plan is what an update would change; empty means nothing to do.
type Plan struct {
	App        *AppRelease
	Data       []File
	DataSource string
	// DataRelease is the whole data section, set when Data is non-empty.
	DataRelease *DataRelease
}

func (p Plan) Empty() bool { return p.App == nil && len(p.Data) == 0 }

// Decide compares the feed with the running app and local gamedata.
func Decide(f Feed, curVersion string, local Manifest, localErr error) Plan {
	var p Plan
	if f.App != nil && CompareVersions(f.App.Version, curVersion) > 0 {
		p.App = f.App
	}
	d := f.Data
	// Data ships with its app version; a feed older than us carries stale data.
	if d == nil || (f.App != nil && CompareVersions(f.App.Version, curVersion) < 0) {
		return p
	}
	if localErr == nil && d.BuildVersion < local.BuildVersion {
		return p
	}
	have := map[string]string{}
	if localErr == nil {
		for _, fl := range local.Files {
			have[fl.Name] = fl.SHA256
		}
	}
	for _, fl := range d.Files {
		if have[fl.Name] != fl.SHA256 {
			p.Data = append(p.Data, fl)
		}
	}
	if len(p.Data) > 0 {
		p.DataSource, p.DataRelease = d.Source, d
	}
	return p
}

// CompareVersions compares MAJOR.MINOR.PATCH (optional leading "v").
// Anything that does not parse compares lowest.
func CompareVersions(a, b string) int {
	va, oka := parseVersion(a)
	vb, okb := parseVersion(b)
	switch {
	case !oka && !okb:
		return 0
	case !oka:
		return -1
	case !okb:
		return 1
	}
	for i := range va {
		if va[i] != vb[i] {
			if va[i] > vb[i] {
				return 1
			}
			return -1
		}
	}
	return 0
}

func parseVersion(s string) ([3]uint64, bool) {
	var v [3]uint64
	parts := strings.Split(strings.TrimPrefix(s, "v"), ".")
	if len(parts) != 3 {
		return v, false
	}
	for i, p := range parts {
		if p == "" {
			return v, false
		}
		for j := 0; j < len(p); j++ {
			if p[j] < '0' || p[j] > '9' {
				return v, false
			}
		}
		n, err := strconv.ParseUint(p, 10, 64)
		if err != nil {
			return v, false
		}
		v[i] = n
	}
	return v, true
}
