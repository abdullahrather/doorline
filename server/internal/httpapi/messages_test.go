package httpapi

import (
	"context"
	"errors"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/abdullahrather/doorline/server/internal/mail"
)

// withSubject keeps the messages with this subject.
func withSubject(sent []mail.Message, subject string) []mail.Message {
	var found []mail.Message
	for _, m := range sent {
		if m.Subject == subject {
			found = append(found, m)
		}
	}
	return found
}

// ticketHolders gives an event's tickets to Ada (two), Bea (German) and Dan (cancelled), and
// passes one of Ada's on to Cem; Ulla's order waits to be paid.
func (a *testAPI) ticketHolders(e saleEvent) {
	a.t.Helper()
	orders := "/public/events/" + e.slug + "/orders"
	guest := e.types["Guest list"]
	ada := a.expect("POST", orders, "", buyer("Ada Lovelace", "ada@example.com", guest, 2), 201)["order"].(map[string]any)["id"].(string)
	german := buyer("Bea Schmidt", "bea@example.com", guest, 1)
	german["locale"] = "de"
	a.expect("POST", orders, "", german, 201)
	dan := a.expect("POST", orders, "", buyer("Dan Brown", "dan@example.com", guest, 1), 201)["order"].(map[string]any)["id"].(string)
	if e.types["Standing"] != "" {
		a.expect("POST", orders, "", buyer("Ulla Unpaid", "ulla@example.com", e.types["Standing"], 1), 201)
	}
	for sql, order := range map[string]string{
		"UPDATE tickets SET holder_name = 'Cem Kaya', holder_email = 'cem@example.com', holder_locale = 'en', holder_token_hash = sha256('cem'::bytea) WHERE id = (SELECT min(id::text)::uuid FROM tickets WHERE order_id = $1)": ada,
		"UPDATE tickets SET status = 'cancelled' WHERE order_id = $1": dan,
	} {
		if _, err := a.pool.Exec(a.t.Context(), sql, order); err != nil {
			a.t.Fatal(err)
		}
	}
}

func TestEventMessagesReachEveryTicketHolderOnce(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(
		map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 20, "max_per_order": 4},
		map[string]any{"name": "Standing", "price_minor": 2500, "quantity": 5, "max_per_order": 4},
	)
	a.ticketHolders(e)
	messages := e.base + "/events/" + e.id + "/messages"

	for _, c := range []struct {
		body  map[string]any
		field string
		want  string
	}{
		{map[string]any{"subject": " ", "body": "Doors at 7"}, "subject", "required"},
		{map[string]any{"subject": "Doors\nBcc: someone@example.com", "body": "Doors at 7"}, "subject", "invalid"},
		{map[string]any{"subject": strings.Repeat("a", 151), "body": "Doors at 7"}, "subject", "too_long"},
		{map[string]any{"subject": "Doors", "body": strings.Repeat("ü", 5001)}, "body", "too_long"},
	} {
		got := a.expect("POST", messages, e.owner, c.body, 422)
		if fields := got["fields"].(map[string]any); fields[c.field] != c.want {
			t.Errorf("%v: fields = %v", c.body, fields)
		}
	}

	sent := a.expect("POST", messages, e.owner, map[string]any{"subject": "Doors open at 7", "body": "Doors open at 19:00.\nThe bar opens at 18:30."}, 201)
	if sent["recipients"] != float64(3) {
		t.Fatalf("sent = %v", sent)
	}
	for _, address := range []string{"ada@example.com", "bea@example.com", "cem@example.com"} {
		if got := withSubject(a.mail.to(address), "Doors open at 7"); len(got) != 1 || !strings.Contains(got[0].Body, "Doors open at 19:00.\nThe bar opens at 18:30.") {
			t.Errorf("%s got %v", address, got)
		}
	}
	if got := withSubject(a.mail.to("bea@example.com"), "Doors open at 7"); !strings.Contains(got[0].Body, "Night Owl Concerts schreibt Ihnen zu Summer Jazz") {
		t.Errorf("German frame: %q", got[0].Body)
	}
	for _, address := range []string{"dan@example.com", "ulla@example.com"} {
		if got := withSubject(a.mail.to(address), "Doors open at 7"); len(got) != 0 {
			t.Errorf("%s has no valid ticket but got %v", address, got)
		}
	}

	list := a.list(messages, e.owner)
	if len(list) != 1 || list[0]["subject"] != "Doors open at 7" || list[0]["sender"] == "" || list[0]["recipients"] != float64(3) {
		t.Errorf("history = %v", list)
	}

	// Five a day, then no more.
	for range messagesPerDay - 1 {
		a.expect("POST", messages, e.owner, map[string]any{"subject": "More news", "body": "News"}, 201)
	}
	a.expect("POST", messages, e.owner, map[string]any{"subject": "Too much", "body": "News"}, 429)

	kai := a.signUpVerified("kai@example.com", "kai password")
	a.join(e.owner, strings.TrimPrefix(e.base, "/organisations/"), "kai@example.com", kai, "door_staff")
	a.expect("POST", messages, kai, map[string]any{"subject": "Hi", "body": "Hi"}, 403)
	if len(a.list(messages, kai)) != messagesPerDay {
		t.Error("door staff can't read the history")
	}
	stranger := a.signUpVerified("stranger@example.com", "stranger password")
	a.expect("GET", messages, stranger, nil, 404)
	a.expect("POST", messages, stranger, map[string]any{"subject": "Hi", "body": "Hi"}, 404)
}

func TestEventMessageNeedsSomeoneToSendTo(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 20, "max_per_order": 4})
	got := a.expect("POST", e.base+"/events/"+e.id+"/messages", e.owner, map[string]any{"subject": "Hi", "body": "Hi"}, 409)
	if errorCode(got) != "no_recipients" {
		t.Errorf("got %v", got)
	}
	if len(a.list(e.base+"/events/"+e.id+"/messages", e.owner)) != 0 {
		t.Error("a message to nobody is in the history")
	}
}

func TestRemindersGoOutOnceADayBefore(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 20, "max_per_order": 4})
	a.ticketHolders(e)
	remind := func() {
		t.Helper()
		if err := a.server.SendReminders(t.Context()); err != nil {
			t.Fatal(err)
		}
		a.server.WaitForMail()
	}

	remind() // a month ahead: too early
	if got := withSubject(a.mail.to("ada@example.com"), "Reminder: Summer Jazz"); len(got) != 0 {
		t.Fatalf("reminded a month ahead: %v", got)
	}
	if _, err := a.pool.Exec(t.Context(), "UPDATE events SET starts_at = now() + interval '20 hours', ends_at = now() + interval '23 hours' WHERE id = $1", e.id); err != nil {
		t.Fatal(err)
	}
	remind()
	remind()
	for _, address := range []string{"ada@example.com", "cem@example.com"} {
		got := withSubject(a.mail.to(address), "Reminder: Summer Jazz")
		if len(got) != 1 || !strings.Contains(got[0].Body, "Harbour Hall, Kai 1, Hamburg") || !strings.Contains(got[0].Body, "http://web.test/en/events/"+e.slug) {
			t.Errorf("%s got %v", address, got)
		}
	}
	if got := withSubject(a.mail.to("bea@example.com"), "Erinnerung: Summer Jazz"); len(got) != 1 || !strings.Contains(got[0].Body, "/de/events/") ||
		!strings.Contains(got[0].Body, "scannen wir die QR-Codes der Tickets") {
		t.Errorf("bea got %v", got)
	}
	if got := withSubject(a.mail.to("dan@example.com"), "Reminder: Summer Jazz"); len(got) != 0 {
		t.Errorf("a cancelled ticket was reminded: %v", got)
	}
}

func TestDraftsAreNotReminded(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 20, "max_per_order": 4})
	a.ticketHolders(e)
	if _, err := a.pool.Exec(t.Context(), "UPDATE events SET published_at = NULL, starts_at = now() + interval '2 hours', ends_at = now() + interval '5 hours' WHERE id = $1", e.id); err != nil {
		t.Fatal(err)
	}
	if err := a.server.SendReminders(t.Context()); err != nil {
		t.Fatal(err)
	}
	a.server.WaitForMail()
	if got := withSubject(a.mail.to("ada@example.com"), "Reminder: Summer Jazz"); len(got) != 0 {
		t.Errorf("a draft was reminded: %v", got)
	}
}

// recipientsFail is the database, except that the first read of an event's ticket holders
// fails; it counts every read.
type recipientsFail struct {
	Database
	reads *int
}

func (d recipientsFail) Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error) {
	if strings.Contains(sql, "name: EventRecipients") {
		*d.reads++
		if *d.reads == 1 {
			return nil, errors.New("connection lost")
		}
	}
	return d.Database.Query(ctx, sql, args...)
}

func TestOneFailedEventDoesNotStopTheOtherReminders(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 20, "max_per_order": 4})
	// Two events of the organiser start within the day.
	if _, err := a.pool.Exec(t.Context(), `
		INSERT INTO events (organisation_id, venue_id, name, description, slug, starts_at, ends_at, time_zone, currency, published_at)
		SELECT organisation_id, venue_id, 'Late Night', '', 'late-night', now() + interval '3 hours', now() + interval '6 hours', time_zone, currency, now()
		FROM events WHERE id = $1`, e.id); err != nil {
		t.Fatal(err)
	}
	if _, err := a.pool.Exec(t.Context(), "UPDATE events SET starts_at = now() + interval '20 hours', ends_at = now() + interval '23 hours' WHERE id = $1", e.id); err != nil {
		t.Fatal(err)
	}
	reads := 0
	a.server.DB = recipientsFail{Database: a.server.DB, reads: &reads}
	if err := a.server.SendReminders(t.Context()); err != nil {
		t.Fatal(err)
	}
	// Reading the first event's ticket holders failed; the second event is still reminded.
	if reads != 2 {
		t.Errorf("read the ticket holders of %d events, want 2", reads)
	}
}

func TestMessagesSentAtOnceKeepToTheDailyLimit(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 20, "max_per_order": 4})
	a.ticketHolders(e)
	messages := e.base + "/events/" + e.id + "/messages"
	statuses := make(chan int, 2*messagesPerDay)
	var wg sync.WaitGroup
	for range 2 * messagesPerDay {
		// Straight to the handler: a.send waits for mail after each call, and a wait while another
		// request starts an email is a race of the test's own making.
		wg.Go(func() {
			req := httptest.NewRequest("POST", messages, strings.NewReader(`{"subject":"News","body":"News"}`))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("Authorization", "Bearer "+e.owner)
			rec := httptest.NewRecorder()
			a.handler.ServeHTTP(rec, req)
			statuses <- rec.Code
		})
	}
	wg.Wait()
	a.server.WaitForMail()
	close(statuses)
	counts := map[int]int{}
	for status := range statuses {
		counts[status]++
	}
	if counts[201] != messagesPerDay || counts[429] != messagesPerDay {
		t.Errorf("answers = %v, want %d of 201 and of 429", counts, messagesPerDay)
	}
}
