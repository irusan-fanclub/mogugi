package app

import (
	"context"
	"crypto/ed25519"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"
)

// Test-only key shared with MoguWorkshop tests/drops-code.test.mjs; never the production key.
const dropsTestSeedHex = "1f8b3c5d7e9a0b2c4d6e8f01234567899876543210fedcba0123456789abcdef"

// The local Worker from `npx wrangler dev --local --port 8787`; never production.
const dropsLocalURL = "http://127.0.0.1:8787/api/drops/report"

func dropsTestKey(t *testing.T) ed25519.PrivateKey {
	seed, err := hex.DecodeString(dropsTestSeedHex)
	if err != nil {
		t.Fatal(err)
	}
	return ed25519.NewKeyFromSeed(seed)
}

func signDropsTestCode(priv ed25519.PrivateKey, issuedAt uint32, userID uint64, name string) string {
	payload := make([]byte, 12, 12+len(name)+ed25519.SignatureSize)
	binary.BigEndian.PutUint32(payload[0:4], issuedAt)
	binary.BigEndian.PutUint64(payload[4:12], userID)
	payload = append(payload, name...)
	raw := append(payload, ed25519.Sign(priv, payload)...)
	return "MOGUGI-" + base64.RawURLEncoding.EncodeToString(raw)
}

// The signer must reproduce MoguWorkshop's golden vector byte for byte.
func TestDropsTestSignerMatchesGoldenVector(t *testing.T) {
	const golden = "MOGUGI-anQygAG2m0umMPNOVGVzdFVzZXLVuYq7jrWgngUFY2_nLbuZ72cqZ7u7LSSwyF94" +
		"KcFUbBGkFgvdkSz7D3zkYc4lrrsxcsh0elF_o-Uc0JvVMo0P"
	raw, err := base64.RawURLEncoding.DecodeString(strings.TrimPrefix(golden, "MOGUGI-"))
	if err != nil {
		t.Fatal(err)
	}
	name := string(raw[12 : len(raw)-ed25519.SignatureSize])
	got := signDropsTestCode(dropsTestKey(t), 1786000000, 123456789012345678, name)
	if got != golden {
		t.Fatalf("got %s\nwant %s", got, golden)
	}
}

// Run with MOGUGI_DROPS_IT=1 against a local `wrangler dev` started with the
// test public key (see MoguWorkshop tests/drops-code.test.mjs).
func TestDropsLocalWorkerIntegration(t *testing.T) {
	if os.Getenv("MOGUGI_DROPS_IT") != "1" {
		t.Skip("set MOGUGI_DROPS_IT=1 with a local wrangler dev on :8787")
	}
	priv := dropsTestKey(t)
	// A fresh user per run: the Worker rate-limits each user for nextAfterSec.
	code := signDropsTestCode(priv, uint32(time.Now().Unix()), uint64(time.Now().UnixNano()), "IntegrationTest")

	u := newDropsUploader()
	u.url = dropsLocalURL
	u.code = func() (string, bool) { return code, true }
	u.server = func() string { return "娜歐" }
	u.SetEnabled(true)
	now := time.Now().UnixMilli()
	for i, s := range dropsSamples {
		m := notice("2", s)
		m.AtMs = now - int64(i)*1000
		u.add(m)
	}
	u.trySend(context.Background())
	st := u.status()
	if st.LastCount != len(dropsSamples) || len(u.queue) != 0 {
		t.Fatalf("status=%+v queued=%d nextAt in %v", st, len(u.queue), time.Until(u.nextAt))
	}
	t.Logf("uploaded %d, next gap %v", st.LastCount, u.gap)

	bad := newDropsUploader()
	bad.url = dropsLocalURL
	bad.code = func() (string, bool) { return code[:len(code)-2] + "AA", true }
	bad.server = func() string { return "娜歐" }
	rec := &statusRecorder{next: http.DefaultTransport}
	bad.client.Transport = rec
	bad.SetEnabled(true)
	bad.add(notice("2", dropsSamples[0]))
	bad.queue[0].at = time.Now().UnixMilli()
	bad.trySend(context.Background())
	t.Logf("tampered code -> %d", rec.status)
	if !bad.stopped {
		t.Fatal("tampered code did not stop uploads (expected 401)")
	}
}

type statusRecorder struct {
	next   http.RoundTripper
	status int
}

func (r *statusRecorder) RoundTrip(req *http.Request) (*http.Response, error) {
	res, err := r.next.RoundTrip(req)
	if res != nil {
		r.status = res.StatusCode
	}
	return res, err
}
