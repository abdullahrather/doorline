// Package tickets signs and checks the codes in tickets' QR codes.
//
// A code is base64url (no padding) of a payload signed with the event's Ed25519 key, then the 64-byte
// signature. The payload is a format byte, the ticket's ID, its event's ID and its ticket type's ID
// (16 bytes each), and the ticket's version (4 bytes, big-endian). Format 1 ends there; format 2,
// for a seat, goes on with its section, row and number, each a length byte and that many bytes of
// UTF-8. A scanner with the event's public key can check a code and read its seat without a connection.
package tickets

import (
	"crypto/ed25519"
	"encoding/base64"
	"encoding/binary"
	"errors"

	"github.com/google/uuid"
)

const (
	format      = 1
	seatFormat  = 2
	payloadSize = 1 + 16*3 + 4
)

// Ticket is what a code says about a ticket.
type Ticket struct {
	ID, EventID, TicketTypeID uuid.UUID
	Version                   uint32
	Seat                      Seat
}

// Seat is a ticket's seat, as printed on it; empty for a ticket without one. Each part is at most
// 255 bytes of UTF-8.
type Seat struct {
	Section, Row, Number string
}

// ErrInvalid means a code wasn't signed by the key it was checked with, or isn't a code at all.
var ErrInvalid = errors.New("tickets: invalid code")

// PublicKey is the public half of the key made from an event's seed.
func PublicKey(seed []byte) ed25519.PublicKey {
	return ed25519.NewKeyFromSeed(seed).Public().(ed25519.PublicKey)
}

// Sign makes the code for t with the key made from its event's seed.
func Sign(seed []byte, t Ticket) string {
	payload := make([]byte, payloadSize, payloadSize+ed25519.SignatureSize)
	payload[0] = format
	copy(payload[1:], t.ID[:])
	copy(payload[17:], t.EventID[:])
	copy(payload[33:], t.TicketTypeID[:])
	binary.BigEndian.PutUint32(payload[49:], t.Version)
	if t.Seat != (Seat{}) {
		payload[0] = seatFormat
		for _, part := range []string{t.Seat.Section, t.Seat.Row, t.Seat.Number} {
			payload = append(append(payload, byte(len(part))), part...)
		}
	}
	code := append(payload, ed25519.Sign(ed25519.NewKeyFromSeed(seed), payload)...)
	return base64.RawURLEncoding.EncodeToString(code)
}

// Verify checks that code was signed with the key whose public half is key, and reads it.
func Verify(key ed25519.PublicKey, code string) (Ticket, error) {
	raw, err := base64.RawURLEncoding.DecodeString(code)
	if err != nil || len(raw) < payloadSize+ed25519.SignatureSize {
		return Ticket{}, ErrInvalid
	}
	end := payloadSize
	var seat []string
	switch raw[0] {
	case format:
	case seatFormat:
		for range 3 {
			if end >= len(raw) {
				return Ticket{}, ErrInvalid
			}
			n := int(raw[end])
			if end+1+n > len(raw) {
				return Ticket{}, ErrInvalid
			}
			seat = append(seat, string(raw[end+1:end+1+n]))
			end += 1 + n
		}
	default:
		return Ticket{}, ErrInvalid
	}
	if len(raw) != end+ed25519.SignatureSize || !ed25519.Verify(key, raw[:end], raw[end:]) {
		return Ticket{}, ErrInvalid
	}
	var t Ticket
	if seat != nil {
		t.Seat = Seat{Section: seat[0], Row: seat[1], Number: seat[2]}
	}
	copy(t.ID[:], raw[1:17])
	copy(t.EventID[:], raw[17:33])
	copy(t.TicketTypeID[:], raw[33:49])
	t.Version = binary.BigEndian.Uint32(raw[49:payloadSize])
	return t, nil
}
