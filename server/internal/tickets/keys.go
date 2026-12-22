package tickets

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"errors"
	"fmt"

	"github.com/google/uuid"
)

const (
	seedSize = 32
	// SecretSize is how long the secret that seals seeds is.
	SecretSize = 32
)

// Keys seals events' seeds for the database, so a copy of the database alone can't sign tickets.
// The zero value has no secret and stores them as they are.
type Keys struct{ aead cipher.AEAD }

// NewKeys seals with secret, which is SecretSize bytes.
func NewKeys(secret []byte) (Keys, error) {
	if len(secret) != SecretSize {
		return Keys{}, fmt.Errorf("tickets: the secret is %d bytes, not %d", len(secret), SecretSize)
	}
	block, err := aes.NewCipher(secret)
	if err != nil {
		return Keys{}, err
	}
	aead, err := cipher.NewGCMWithRandomNonce(block)
	return Keys{aead}, err
}

// NewSeed makes an event's seed, as the database keeps it.
func (k Keys) NewSeed(eventID uuid.UUID) []byte {
	seed := make([]byte, seedSize)
	_, _ = rand.Read(seed) // never fails
	return k.Seal(eventID, seed)
}

// Sealing reports whether there is a secret to seal with.
func (k Keys) Sealing() bool { return k.aead != nil }

// Seal encrypts a seed for its event: it can't be opened as another event's.
func (k Keys) Seal(eventID uuid.UUID, seed []byte) []byte {
	if k.aead == nil {
		return seed
	}
	return k.aead.Seal(nil, nil, seed, eventID[:])
}

// Open gives an event's seed from what the database keeps: sealed, or as it is from before there
// was a secret.
func (k Keys) Open(eventID uuid.UUID, stored []byte) ([]byte, error) {
	if len(stored) == seedSize {
		return stored, nil
	}
	if k.aead == nil {
		return nil, errors.New("tickets: the event's key is sealed and there is no secret to open it with")
	}
	seed, err := k.aead.Open(nil, nil, stored, eventID[:])
	if err != nil {
		return nil, fmt.Errorf("tickets: the event's key doesn't open with this secret: %w", err)
	}
	return seed, nil
}
