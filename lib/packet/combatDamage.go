package packet

import (
	"crypto/aes"
	"crypto/cipher"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"math"
	"strings"
	"sync"
)

// Hit-damage block encodings, the Byte after the hit options (client v174+).
const (
	combatHitEncodingPlain     = 0
	combatHitEncodingEncrypted = 1
)

const combatHitBlockSize = 32

// CombatHitKeyHex and CombatHitIVHex are the AES-256 key (raw bytes, hex) and
// CBC IV (hex) of encrypted hit damage, injected at build time:
//
//	-ldflags "-X github.com/irusan-fanclub/mogugi/lib/packet.CombatHitKeyHex=<hex>
//	          -X github.com/irusan-fanclub/mogugi/lib/packet.CombatHitIVHex=<hex>"
//
// build.ps1 / release.ps1 / dev-run.ps1 read them from the environment or
// protocol-keys.txt (see keys-lib.ps1). Recheck both on every client update.
var (
	CombatHitKeyHex = ""
	CombatHitIVHex  = ""
)

// ErrCombatHitKeyMissing means the binary was built without the hit keys.
var ErrCombatHitKeyMissing = errors.New("combat hit key not built in")

var combatHitCipher = sync.OnceValues(func() (cipher.Block, []byte) {
	key, kerr := hex.DecodeString(strings.TrimSpace(CombatHitKeyHex))
	iv, ierr := hex.DecodeString(strings.TrimSpace(CombatHitIVHex))
	if kerr != nil || ierr != nil || len(key) != 32 || len(iv) != aes.BlockSize {
		return nil, nil
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, nil
	}
	return block, iv
})

// combatHitValues is the damage block of a hit record.
type combatHitValues struct {
	Damage     float32
	Wound      float32
	ManaDamage uint32
	Extra      uint32 // meaning unknown
}

// decryptCombatHit decodes one encrypted damage block: AES-256-CBC with a fresh
// IV per record, 16 little-endian bytes of values, then 16 zero bytes (no PKCS#7).
func decryptCombatHit(ct []byte) (combatHitValues, error) {
	block, iv := combatHitCipher()
	if block == nil {
		return combatHitValues{}, ErrCombatHitKeyMissing
	}
	if len(ct) != combatHitBlockSize {
		return combatHitValues{}, fmt.Errorf("decryptCombatHit: length %d, want %d", len(ct), combatHitBlockSize)
	}
	var plain [combatHitBlockSize]byte
	cipher.NewCBCDecrypter(block, iv).CryptBlocks(plain[:], ct)
	for _, b := range plain[16:] {
		if b != 0 {
			return combatHitValues{}, fmt.Errorf("decryptCombatHit: non-zero padding % x", plain[16:])
		}
	}
	v := combatHitValues{
		Damage:     math.Float32frombits(binary.LittleEndian.Uint32(plain[0:])),
		Wound:      math.Float32frombits(binary.LittleEndian.Uint32(plain[4:])),
		ManaDamage: binary.LittleEndian.Uint32(plain[8:]),
		Extra:      binary.LittleEndian.Uint32(plain[12:]),
	}
	if !finite32(v.Damage) || !finite32(v.Wound) {
		return combatHitValues{}, fmt.Errorf("decryptCombatHit: non-finite values %v / %v", v.Damage, v.Wound)
	}
	return v, nil
}

func finite32(f float32) bool {
	return !math.IsNaN(float64(f)) && !math.IsInf(float64(f), 0)
}
