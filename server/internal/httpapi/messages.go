package httpapi

import (
	"context"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/abdullahrather/doorline/server/internal/db"
	"github.com/abdullahrather/doorline/server/internal/mail"
)

// Emails to an event's ticket holders: messages organisers write, and the reminder a day before.

const (
	maxMessageSubject = 150
	maxMessageBody    = 5000
	// messagesPerDay is how many messages an event sends in messageWindow at most, so a ticket
	// holder's inbox isn't flooded.
	messagesPerDay = 5
	messageWindow  = 24 * time.Hour
	// reminderWithin is how long before an event starts its ticket holders are reminded.
	reminderWithin = 24 * time.Hour
)

func (s *Server) ListEventMessages(ctx context.Context, request ListEventMessagesRequestObject) (ListEventMessagesResponseObject, error) {
	event, found, err := s.memberEvent(ctx, request.OrganisationId, request.EventId)
	if err != nil {
		return nil, err
	}
	if !found {
		return ListEventMessages404JSONResponse{notFound()}, nil
	}
	rows, err := s.queries().ListEventMessages(ctx, event.ID)
	if err != nil {
		return nil, err
	}
	list := []EventMessage{}
	for _, m := range rows {
		list = append(list, EventMessage{Id: m.ID, Subject: m.Subject, Body: m.Body, Recipients: int(m.Recipients), Sender: m.Sender, CreatedAt: m.CreatedAt})
	}
	return ListEventMessages200JSONResponse(list), nil
}

func (s *Server) SendEventMessage(ctx context.Context, request SendEventMessageRequestObject) (SendEventMessageResponseObject, error) {
	event, status, err := s.editableEvent(ctx, request.OrganisationId, request.EventId)
	if err != nil {
		return nil, err
	}
	switch status {
	case eventNotFound:
		return SendEventMessage404JSONResponse{notFound()}, nil
	case eventForbidden:
		return SendEventMessage403JSONResponse{forbidden()}, nil
	}
	subject := strings.TrimSpace(request.Body.Subject)
	body := strings.TrimSpace(strings.ReplaceAll(request.Body.Body, "\r\n", "\n"))
	fields := map[string]string{}
	switch {
	case subject == "":
		fields["subject"] = "required"
	case utf8.RuneCountInString(subject) > maxMessageSubject:
		fields["subject"] = "too_long"
	case strings.ContainsAny(subject, "\r\n"):
		fields["subject"] = "invalid"
	}
	switch {
	case body == "":
		fields["body"] = "required"
	case utf8.RuneCountInString(body) > maxMessageBody:
		fields["body"] = "too_long"
	}
	if len(fields) > 0 {
		return SendEventMessage422JSONResponse{invalid(fields)}, nil
	}

	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	if err := q.LockEventMessages(ctx, event.ID.String()); err != nil {
		return nil, err
	}
	recent, err := q.CountRecentEventMessages(ctx, db.CountRecentEventMessagesParams{EventID: event.ID, CreatedAt: time.Now().Add(-messageWindow)})
	if err != nil {
		return nil, err
	}
	if recent >= messagesPerDay {
		return SendEventMessage429JSONResponse{tooMany()}, nil
	}
	recipients, err := q.EventRecipients(ctx, event.ID)
	if err != nil {
		return nil, err
	}
	if len(recipients) == 0 {
		return SendEventMessage409JSONResponse{Code: "no_recipients", Message: "Nobody has a valid ticket yet."}, nil
	}
	organiser, err := q.GetEventOrganiser(ctx, event.ID)
	if err != nil {
		return nil, err
	}
	sender := currentUser(ctx)
	saved, err := q.CreateEventMessage(ctx, db.CreateEventMessageParams{
		EventID: event.ID, SentBy: &sender.ID, Subject: subject, Body: body, Recipients: int32(len(recipients)),
	})
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	for _, r := range recipients {
		s.send(ctx, messageEmail(r, organiser, event, subject, body))
	}
	return SendEventMessage201JSONResponse(EventMessage{
		Id: saved.ID, Subject: saved.Subject, Body: saved.Body, Recipients: int(saved.Recipients), Sender: sender.Name, CreatedAt: saved.CreatedAt,
	}), nil
}

// messageEmail is an organiser's message to one ticket holder, in a frame in their language
// that says who sends it and why they get it.
func messageEmail(r db.EventRecipientsRow, organiser string, event db.Event, subject, body string) mail.Message {
	if r.Locale == "de" {
		return mail.Message{To: r.Email, Subject: subject, Body: fmt.Sprintf(
			"Hallo %s,\n\n%s schreibt Ihnen zu %s am %s:\n\n%s\n\nSie bekommen diese E-Mail, weil Sie ein Ticket für %s haben.\n\nDoorline",
			r.Name, organiser, event.Name, formatWhen(event.StartsAt, event.TimeZone, true), body, event.Name)}
	}
	return mail.Message{To: r.Email, Subject: subject, Body: fmt.Sprintf(
		"Hi %s,\n\n%s writes about %s on %s:\n\n%s\n\nYou get this email because you have a ticket for %s.\n\nDoorline",
		r.Name, organiser, event.Name, formatWhen(event.StartsAt, event.TimeZone, false), body, event.Name)}
}

// SendReminders emails the ticket holders of every published event that starts within a day
// and wasn't reminded yet. Each event is marked first, so it is reminded once, even when two
// servers look at the same time; an event whose ticket holders can't be read is logged and skipped.
func (s *Server) SendReminders(ctx context.Context) error {
	q := s.queries()
	events, err := q.ClaimReminders(ctx, int32(reminderWithin/time.Minute))
	if err != nil {
		return err
	}
	for _, event := range events {
		recipients, err := q.EventRecipients(ctx, event.ID)
		if err != nil {
			// The event is marked already, so it isn't tried again; the others still go out.
			s.Log.Error("reminder recipients failed", "event", event.ID, "err", err)
			continue
		}
		for _, r := range recipients {
			s.send(ctx, reminderEmail(r, event, s.WebURL))
		}
		s.Log.Info("reminders sent", "event", event.ID, "recipients", len(recipients))
	}
	return nil
}

// RemindEvery looks for events to remind about at once and then every interval, until ctx ends.
func (s *Server) RemindEvery(ctx context.Context, interval time.Duration) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		if err := s.SendReminders(ctx); err != nil && ctx.Err() == nil {
			s.Log.Error("reminders failed", "err", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func reminderEmail(r db.EventRecipientsRow, event db.ClaimRemindersRow, webURL string) mail.Message {
	de := r.Locale == "de"
	lang := "en"
	if de {
		lang = "de"
	}
	link := fmt.Sprintf("%s/%s/events/%s", webURL, lang, event.Slug)
	where := fmt.Sprintf("%s, %s, %s", event.VenueName, event.VenueAddress, event.VenueCity)
	if de {
		return mail.Message{To: r.Email, Subject: "Erinnerung: " + event.Name, Body: fmt.Sprintf(
			"Hallo %s,\n\nbald ist es so weit: %s von %s.\n\nWann: %s\nWo: %s\n\nIhre Tickets sind in der E-Mail zu Ihrer Bestellung. Am Einlass scannen wir die QR-Codes der Tickets, auf dem Handy oder ausgedruckt.\n\n%s\n\nDoorline",
			r.Name, event.Name, event.Organiser, formatWhen(event.StartsAt, event.TimeZone, true), where, link)}
	}
	return mail.Message{To: r.Email, Subject: "Reminder: " + event.Name, Body: fmt.Sprintf(
		"Hi %s,\n\nit's nearly time: %s by %s.\n\nWhen: %s\nWhere: %s\n\nYour tickets are in the email for your order. At the door we scan their QR codes, on your phone or printed.\n\n%s\n\nDoorline",
		r.Name, event.Name, event.Organiser, formatWhen(event.StartsAt, event.TimeZone, false), where, link)}
}
