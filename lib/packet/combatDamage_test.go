package packet

import (
	"bufio"
	"crypto/cipher"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"math"
	"os"
	"strings"
	"testing"
)

// TestMain loads the hit keys unless -ldflags set them: environment first, then
// protocol-keys.txt at the repo root; tests that need them skip otherwise.
func TestMain(m *testing.M) {
	if CombatHitKeyHex == "" {
		CombatHitKeyHex = os.Getenv("MOGUGI_COMBAT_KEY_HEX")
		CombatHitIVHex = os.Getenv("MOGUGI_COMBAT_IV_HEX")
	}
	if CombatHitKeyHex == "" || CombatHitIVHex == "" {
		if f, err := os.Open("../../protocol-keys.txt"); err == nil {
			sc := bufio.NewScanner(f)
			for sc.Scan() {
				k, v, ok := strings.Cut(sc.Text(), "=")
				if !ok {
					continue
				}
				switch strings.TrimSpace(k) {
				case "CombatHitKeyHex":
					CombatHitKeyHex = strings.TrimSpace(v)
				case "CombatHitIVHex":
					CombatHitIVHex = strings.TrimSpace(v)
				}
			}
			f.Close()
		}
	}
	os.Exit(m.Run())
}

func requireCombatHitKey(t *testing.T) (cipher.Block, []byte) {
	t.Helper()
	block, iv := combatHitCipher()
	if block == nil {
		t.Skip("combat hit keys not set (MOGUGI_COMBAT_KEY_HEX / protocol-keys.txt)")
	}
	return block, iv
}

// Synthetic vector from the CN149 hand-off notes; not real combat data.
const syntheticHitCiphertext = "842416af10bfcd73f61b855b1f9558b4029d3beeecb754cc6b9eadfa99b8938b"

func TestDecryptCombatHitSyntheticVector(t *testing.T) {
	requireCombatHitKey(t)
	ct, _ := hex.DecodeString(syntheticHitCiphertext)
	v, err := decryptCombatHit(ct)
	if err != nil {
		t.Fatal(err)
	}
	want := combatHitValues{Damage: 12345.625, Wound: 12.5, ManaDamage: 9, Extra: 7}
	if v != want {
		t.Fatalf("got %+v, want %+v", v, want)
	}
}

func TestDecryptCombatHitWithoutKey(t *testing.T) {
	if block, _ := combatHitCipher(); block != nil {
		t.Skip("keys are set")
	}
	if _, err := decryptCombatHit(make([]byte, combatHitBlockSize)); !errors.Is(err, ErrCombatHitKeyMissing) {
		t.Fatalf("err = %v, want ErrCombatHitKeyMissing", err)
	}
}

// encryptHitBlock is the inverse of decryptCombatHit, for building test records.
func encryptHitBlock(t *testing.T, plain [combatHitBlockSize]byte) []byte {
	block, iv := requireCombatHitKey(t)
	ct := make([]byte, combatHitBlockSize)
	cipher.NewCBCEncrypter(block, iv).CryptBlocks(ct, plain[:])
	return ct
}

func hitPlain(damage, wound float32, mana, extra uint32) [combatHitBlockSize]byte {
	var p [combatHitBlockSize]byte
	binary.LittleEndian.PutUint32(p[0:], math.Float32bits(damage))
	binary.LittleEndian.PutUint32(p[4:], math.Float32bits(wound))
	binary.LittleEndian.PutUint32(p[8:], mana)
	binary.LittleEndian.PutUint32(p[12:], extra)
	return p
}

func TestDecryptCombatHitRejectsBadBlocks(t *testing.T) {
	p := hitPlain(1, 0, 0, 0)
	p[20] = 1
	if _, err := decryptCombatHit(encryptHitBlock(t, p)); err == nil {
		t.Fatal("non-zero padding accepted")
	}
	if _, err := decryptCombatHit(encryptHitBlock(t, hitPlain(float32(math.NaN()), 0, 0, 0))); err == nil {
		t.Fatal("NaN damage accepted")
	}
	if _, err := decryptCombatHit(make([]byte, 16)); err == nil {
		t.Fatal("short block accepted")
	}
}

// victimRecord builds a TakeHit sub-record: header, hit options, then block.
func victimRecord(block ...IMessageElem) Message {
	msg := Message{
		NewMessageElemInt(1),          // combatActionId
		NewMessageElemLong(0x10_0001), // entityId
		NewMessageElemByte(CombatActionTypeTakeHit),
		NewMessageElemShort(0), // stun
		NewMessageElemShort(0), // skillId
		NewMessageElemShort(0), // subSkillId
		NewMessageElemShort(0), // unk1
		NewMessageElemInt(CombatActionHitOptionsCritical),
	}
	msg = append(msg, block...)
	// Tail after the block (shape not relied on by the parser).
	return append(msg, NewMessageElemFloat(0), NewMessageElemFloat(0))
}

func TestParseCombatHitPlainFormats(t *testing.T) {
	cases := []struct {
		name string
		msg  Message
		want CombatActionPacketHitInfo
	}{
		{"v173", victimRecord(NewMessageElemFloat(100), NewMessageElemFloat(1), NewMessageElemInt(5), NewMessageElemInt(0)),
			CombatActionPacketHitInfo{Options: CombatActionHitOptionsCritical, Damage: 100, Wound: 1, ManaDamage: 5}},
		{"v174 plain", victimRecord(NewMessageElemByte(0), NewMessageElemFloat(200), NewMessageElemFloat(2), NewMessageElemInt(6), NewMessageElemInt(0)),
			CombatActionPacketHitInfo{Options: CombatActionHitOptionsCritical, Damage: 200, Wound: 2, ManaDamage: 6}},
	}
	for _, c := range cases {
		p, err := parseCombatActionPacket(1, c.msg)
		if err != nil {
			t.Fatalf("%s: %v", c.name, err)
		}
		if p.Hit == nil || *p.Hit != c.want {
			t.Fatalf("%s: hit = %+v, want %+v", c.name, p.Hit, c.want)
		}
	}
}

func TestParseCombatHitEncrypted(t *testing.T) {
	ct := encryptHitBlock(t, hitPlain(4321.5, 3, 2, 1))
	p, err := parseCombatActionPacket(1, victimRecord(NewMessageElemByte(1), NewMessageElemInt(uint32(len(ct))), NewMessageElemBin(ct)))
	if err != nil {
		t.Fatal(err)
	}
	want := CombatActionPacketHitInfo{Options: CombatActionHitOptionsCritical, Damage: 4321.5, Wound: 3, ManaDamage: 2}
	if p.Hit == nil || *p.Hit != want {
		t.Fatalf("hit = %+v, want %+v", p.Hit, want)
	}
}

func TestParseCombatHitRejectsBadEncryptedBlock(t *testing.T) {
	ct := make([]byte, combatHitBlockSize)
	bad := []Message{
		victimRecord(NewMessageElemByte(1), NewMessageElemInt(16), NewMessageElemBin(ct)), // length mismatch
		victimRecord(NewMessageElemByte(2), NewMessageElemInt(32), NewMessageElemBin(ct)), // unknown encoding
		victimRecord(NewMessageElemByte(1), NewMessageElemBin(ct)),                        // missing length
	}
	for i, m := range bad {
		if _, err := parseCombatActionPacket(1, m); err == nil {
			t.Fatalf("case %d accepted", i)
		}
	}
}
