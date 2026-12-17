package tickets

import (
	"bytes"
	"encoding/base64"
	"testing"

	"github.com/google/uuid"
)

func seed(b byte) []byte { return bytes.Repeat([]byte{b}, 32) }

func TestASignedCodeReadsBack(t *testing.T) {
	want := Ticket{ID: uuid.New(), EventID: uuid.New(), TicketTypeID: uuid.New(), Version: 3}
	code := Sign(seed(1), want)
	got, err := Verify(PublicKey(seed(1)), code)
	if err != nil || got != want {
		t.Fatalf("Verify = %+v, %v; want %+v", got, err, want)
	}
	if len(code) != 156 {
		t.Errorf("code is %d characters, want 156", len(code))
	}
}

func TestForgedCodesAreRefused(t *testing.T) {
	ticket := Ticket{ID: uuid.New(), EventID: uuid.New(), TicketTypeID: uuid.New(), Version: 1}
	code := Sign(seed(1), ticket)
	raw, _ := base64.RawURLEncoding.DecodeString(code)

	flipped := bytes.Clone(raw)
	flipped[52] ^= 1 // the version: 1 becomes 0, as if an older code were reused
	tampered := base64.RawURLEncoding.EncodeToString(flipped)

	otherFormat := bytes.Clone(raw)
	otherFormat[0] = 2

	for name, c := range map[string]string{
		"another event's key": code,
		"changed payload":     tampered,
		"other format":        base64.RawURLEncoding.EncodeToString(otherFormat),
		"cut short":           code[:100],
		"not base64":          "not a code!",
		"empty":               "",
	} {
		key := PublicKey(seed(1))
		if name == "another event's key" {
			key = PublicKey(seed(2))
		}
		if _, err := Verify(key, c); err != ErrInvalid {
			t.Errorf("%s: err = %v, want ErrInvalid", name, err)
		}
	}
}
