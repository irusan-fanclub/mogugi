// Command updatefeed builds, signs and verifies the auto-update feed.
package main

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/irusan-fanclub/mogugi/lib/update"
)

const keyFile = "update-sign.key"

const usage = `usage:
  updatefeed keygen
  updatefeed build --version X --notes F --exe P --gamedata D --out FILE
                   [--data-only --base URL_OR_FILE] [--key update-sign.key]
  updatefeed verify --feed FILE --files DIR [--live URL_OR_FILE]

verify prints "<local path><TAB><r2 key>" lines for the upload step.
Dry runs: MOGUGI_UPDATE_PUBKEY (hex) replaces the committed public key,
but only when MOGUGI_UPDATE_FEED is also set.
`

func main() {
	if len(os.Args) < 2 {
		fmt.Fprint(os.Stderr, usage)
		os.Exit(2)
	}
	var err error
	switch os.Args[1] {
	case "keygen":
		err = keygen()
	case "build":
		err = build(os.Args[2:])
	case "verify":
		err = verify(os.Args[2:])
	default:
		fmt.Fprint(os.Stderr, usage)
		os.Exit(2)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "updatefeed:", err)
		os.Exit(1)
	}
}

func pubKey() string {
	if k := os.Getenv("MOGUGI_UPDATE_PUBKEY"); k != "" && os.Getenv("MOGUGI_UPDATE_FEED") != "" {
		return k
	}
	return update.PublicKeyHex
}

func keygen() error {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return err
	}
	f, err := os.OpenFile(keyFile, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return fmt.Errorf("%s: %w (refusing to overwrite)", keyFile, err)
	}
	_, werr := f.WriteString(hex.EncodeToString(priv.Seed()) + "\n")
	if cerr := f.Close(); werr == nil {
		werr = cerr
	}
	if werr != nil {
		return werr
	}
	fmt.Println("PublicKeyHex=" + hex.EncodeToString(pub))
	return nil
}

// loadFeed reads a signed feed from a file or an http(s) URL and verifies it.
func loadFeed(src string) (update.Feed, error) {
	var raw []byte
	var err error
	if strings.HasPrefix(src, "http://") || strings.HasPrefix(src, "https://") {
		c := http.Client{Timeout: 30 * time.Second}
		resp, e := c.Get(src)
		if e != nil {
			return update.Feed{}, e
		}
		defer resp.Body.Close()
		if resp.StatusCode != 200 {
			return update.Feed{}, fmt.Errorf("%s: HTTP %d", src, resp.StatusCode)
		}
		raw, err = io.ReadAll(io.LimitReader(resp.Body, 64<<10+1))
	} else {
		raw, err = os.ReadFile(src)
	}
	if err != nil {
		return update.Feed{}, err
	}
	f, _, err := update.ParseSigned(raw, pubKey(), nil)
	return f, err
}

func build(args []string) error {
	fs := flag.NewFlagSet("build", flag.ContinueOnError)
	ver := fs.String("version", "", "app version")
	notes := fs.String("notes", "", "release notes file")
	exe := fs.String("exe", "", "app exe")
	gd := fs.String("gamedata", "", "gamedata dir")
	out := fs.String("out", "", "output update.json")
	dataOnly := fs.Bool("data-only", false, "data-only release")
	base := fs.String("base", "", "live feed URL or file (data-only)")
	key := fs.String("key", keyFile, "signing seed file")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if *out == "" || *gd == "" {
		return errors.New("--out and --gamedata are required")
	}
	in := update.BuildInput{AppVersion: *ver, NotesPath: *notes, ExePath: *exe, GameDataDir: *gd,
		DataOnly: *dataOnly, Now: time.Now()}
	if *dataOnly {
		if *base == "" {
			return errors.New("--data-only needs --base")
		}
		b, err := loadFeed(*base)
		if err != nil {
			return fmt.Errorf("base: %w", err)
		}
		in.Base = &b
	}
	feed, err := update.BuildFeed(in)
	if err != nil {
		return err
	}
	payload, err := update.MarshalPayload(feed)
	if err != nil {
		return err
	}
	seed, err := os.ReadFile(*key)
	if err != nil {
		return err
	}
	raw, err := update.Sign(payload, string(seed))
	if err != nil {
		return err
	}
	if _, _, err := update.ParseSigned(raw, pubKey(), nil); err != nil {
		return fmt.Errorf("self-check against committed key failed: %w", err)
	}
	return os.WriteFile(*out, raw, 0o644)
}

func verify(args []string) error {
	fs := flag.NewFlagSet("verify", flag.ContinueOnError)
	feedPath := fs.String("feed", "", "update.json to verify")
	dir := fs.String("files", "", "unzipped release dir")
	live := fs.String("live", "", "live feed URL or file")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if *feedPath == "" || *dir == "" {
		return errors.New("--feed and --files are required")
	}
	f, err := loadFeed(*feedPath)
	if err != nil {
		return err
	}
	var lf *update.Feed
	if *live != "" {
		l, err := loadFeed(*live)
		if err != nil {
			return fmt.Errorf("live: %w", err)
		}
		if err := update.CheckNoDowngrade(l, f); err != nil {
			return err
		}
		lf = &l
	}
	ups, err := update.VerifyFiles(f, *dir, lf)
	if err != nil {
		return err
	}
	for _, u := range ups {
		fmt.Printf("%s\t%s\n", u.Local, u.Key)
	}
	return nil
}
