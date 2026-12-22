package tickets

import (
	"bytes"
	"testing"

	"github.com/google/uuid"
)

func TestKeysSealSeedsForTheirEvent(t *testing.T) {
	keys, err := NewKeys(bytes.Repeat([]byte{1}, SecretSize))
	if err != nil {
		t.Fatal(err)
	}
	other, _ := NewKeys(bytes.Repeat([]byte{2}, SecretSize))
	event, seed := uuid.New(), bytes.Repeat([]byte{7}, 32)
	stored := keys.Seal(event, seed)
	if bytes.Contains(stored, seed) {
		t.Fatal("the seed is readable in what is stored")
	}
	if got, err := keys.Open(event, stored); err != nil || !bytes.Equal(got, seed) {
		t.Fatalf("Open = %x, %v", got, err)
	}
	changed := bytes.Clone(stored)
	changed[20] ^= 1
	for name, open := range map[string]func() ([]byte, error){
		"another event's": func() ([]byte, error) { return keys.Open(uuid.New(), stored) },
		"another secret":  func() ([]byte, error) { return other.Open(event, stored) },
		"no secret":       func() ([]byte, error) { return Keys{}.Open(event, stored) },
		"changed":         func() ([]byte, error) { return keys.Open(event, changed) },
	} {
		if _, err := open(); err == nil {
			t.Errorf("%s: opened", name)
		}
	}
	// Seeds from before there was a secret still work.
	if got, err := keys.Open(event, seed); err != nil || !bytes.Equal(got, seed) {
		t.Fatalf("an unsealed seed: %x, %v", got, err)
	}
	if _, err := NewKeys([]byte("short")); err == nil {
		t.Fatal("a short secret was accepted")
	}
}
