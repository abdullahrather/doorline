package mail

import (
	"bytes"
	"encoding/base64"
	"io"
	"mime"
	"mime/multipart"
	"net/mail"
	"strings"
	"testing"
	"time"
)

var now = time.Date(2026, 7, 1, 19, 0, 0, 0, time.UTC)

func TestPlainMessage(t *testing.T) {
	raw := format("Doorline <no-reply@doorline.example>", Message{To: "ada@example.com", Subject: "Ihre Tickets für Sommer", Body: "Hallo\nAda"}, now)
	msg, err := mail.ReadMessage(bytes.NewReader(raw))
	if err != nil {
		t.Fatal(err)
	}
	subject, _ := new(mime.WordDecoder).DecodeHeader(msg.Header.Get("Subject"))
	body, _ := io.ReadAll(msg.Body)
	if subject != "Ihre Tickets für Sommer" || msg.Header.Get("Content-Type") != "text/plain; charset=utf-8" || string(body) != "Hallo\r\nAda\r\n" {
		t.Fatalf("subject %q, type %q, body %q", subject, msg.Header.Get("Content-Type"), body)
	}
}

func TestAttachmentsComeBackWhole(t *testing.T) {
	pdf := bytes.Repeat([]byte("%PDF-1.7 \x00\xff binary "), 40)
	raw := format("no-reply@doorline.example", Message{To: "ada@example.com", Subject: "Tickets", Body: "See the file.",
		Attachments: []Attachment{{Name: "doorline-tickets-1A2B3C4D.pdf", ContentType: "application/pdf", Data: pdf}}}, now)
	for _, line := range strings.Split(string(raw), "\r\n") {
		if len(line) > 998 {
			t.Fatalf("line of %d characters", len(line))
		}
	}
	msg, err := mail.ReadMessage(bytes.NewReader(raw))
	if err != nil {
		t.Fatal(err)
	}
	media, params, err := mime.ParseMediaType(msg.Header.Get("Content-Type"))
	if err != nil || media != "multipart/mixed" {
		t.Fatalf("type %q (%v)", media, err)
	}
	r := multipart.NewReader(msg.Body, params["boundary"])
	text, err := r.NextPart()
	if err != nil {
		t.Fatal(err)
	}
	if body, _ := io.ReadAll(text); string(body) != "See the file.\r\n" {
		t.Fatalf("text = %q", body)
	}
	file, err := r.NextPart()
	if err != nil {
		t.Fatal(err)
	}
	encoded, _ := io.ReadAll(file)
	got, err := base64.StdEncoding.DecodeString(strings.ReplaceAll(string(encoded), "\r\n", ""))
	if err != nil || !bytes.Equal(got, pdf) || file.FileName() != "doorline-tickets-1A2B3C4D.pdf" || file.Header.Get("Content-Type") != "application/pdf; name=doorline-tickets-1A2B3C4D.pdf" {
		t.Fatalf("file %q, %q, equal %v (%v)", file.FileName(), file.Header.Get("Content-Type"), bytes.Equal(got, pdf), err)
	}
	if _, err := r.NextPart(); err != io.EOF {
		t.Fatalf("more parts: %v", err)
	}
}
