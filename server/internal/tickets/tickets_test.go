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

func TestASeatedCodeReadsBackWithItsSeat(t *testing.T) {
	want := Ticket{ID: uuid.New(), EventID: uuid.New(), TicketTypeID: uuid.New(), Version: 2,
		Seat: Seat{Section: "Parkett links", Row: "C", Number: "12"}}
	code := Sign(seed(1), want)
	got, err := Verify(PublicKey(seed(1)), code)
	if err != nil || got != want {
		t.Fatalf("Verify = %+v, %v; want %+v", got, err, want)
	}
	raw, _ := base64.RawURLEncoding.DecodeString(code)
	if raw[0] != 2 {
		t.Errorf("format = %d, want 2", raw[0])
	}
}

func TestAChangedSeatIsRefused(t *testing.T) {
	code := Sign(seed(1), Ticket{ID: uuid.New(), EventID: uuid.New(), TicketTypeID: uuid.New(), Version: 1,
		Seat: Seat{Section: "Stalls", Row: "C", Number: "12"}})
	raw, _ := base64.RawURLEncoding.DecodeString(code)

	moved := bytes.Clone(raw)
	moved[53+1+len("Stalls")+1+len("C")+1+1] = '1' // seat 12 becomes 11
	noSeat := bytes.Clone(raw)
	noSeat[0] = 1 // read as a code without a seat
	longPart := bytes.Clone(raw)
	longPart[53] = 255 // the section claims to run past the end

	for name, b := range map[string][]byte{"moved seat": moved, "seat dropped": noSeat, "part too long": longPart, "cut in the seat": raw[:60]} {
		if _, err := Verify(PublicKey(seed(1)), base64.RawURLEncoding.EncodeToString(b)); err != ErrInvalid {
			t.Errorf("%s: err = %v, want ErrInvalid", name, err)
		}
	}
}
