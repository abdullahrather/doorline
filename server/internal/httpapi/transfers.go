package httpapi

import (
	"context"
	"fmt"
	"net/url"
	"strings"
	"time"

	"github.com/abdullahrather/doorline/server/internal/auth"
	"github.com/abdullahrather/doorline/server/internal/db"
	"github.com/abdullahrather/doorline/server/internal/mail"
	"github.com/abdullahrather/doorline/server/internal/ticketpdf"
	"github.com/abdullahrather/doorline/server/internal/tickets"
	"github.com/google/uuid"
)

var notTransferable = Error{Code: "not_transferable", Message: "This ticket can't be sent on."}

// recipient is who a ticket is being sent to, checked.
type recipient struct {
	email, name string
	locale      Locale
}

// checkRecipient checks a transfer's input as an order's buyer details are checked.
func checkRecipient(in *TransferInput) (recipient, map[string]string) {
	r := recipient{email: normaliseEmail(in.Email), name: strings.TrimSpace(in.Name), locale: En}
	fields := map[string]string{}
	if !validEmail(r.email) {
		fields["email"] = "invalid"
	}
	checkLine(fields, "name", r.name, 100, true)
	if in.Locale != nil {
		if !in.Locale.Valid() {
			fields["locale"] = "invalid"
		}
		r.locale = *in.Locale
	}
	return r, fields
}

// transferable reports whether a ticket can still be sent on: it lets someone in and its event hasn't ended.
func transferable(t db.Ticket, eventEnds time.Time) bool {
	return t.Status == "valid" && time.Now().Before(eventEnds)
}

// transfer gives a locked ticket to r and returns the token for their link.
func transfer(ctx context.Context, q *db.Queries, t db.Ticket, r recipient) (string, error) {
	token, hash, err := auth.NewToken()
	if err != nil {
		return "", err
	}
	locale := string(r.locale)
	err = q.TransferTicket(ctx, db.TransferTicketParams{ID: t.ID, HolderName: &r.name, HolderEmail: &r.email, HolderLocale: &locale, HolderTokenHash: hash})
	return token, err
}

func (s *Server) TransferOrderTicket(ctx context.Context, request TransferOrderTicketRequestObject) (TransferOrderTicketResponseObject, error) {
	r, fields := checkRecipient(request.Body)
	if len(fields) > 0 {
		return TransferOrderTicket422JSONResponse{invalid(fields)}, nil
	}
	allowed, err := s.OrderLimit.Allow(ctx, "transfers:"+clientIP(ctx))
	if err != nil {
		return nil, err
	}
	if !allowed {
		return TransferOrderTicket429JSONResponse{tooMany()}, nil
	}
	row, err := s.queries().GetOrderByToken(ctx, auth.HashToken(request.Token))
	if isNoRows(err) {
		return TransferOrderTicket404JSONResponse{notFound()}, nil
	}
	if err != nil {
		return nil, err
	}

	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	// Locked, so two transfers at once can't both send it.
	t, err := q.LockOrderTicket(ctx, db.LockOrderTicketParams{ID: request.TicketId, OrderID: row.Order.ID})
	if isNoRows(err) {
		return TransferOrderTicket404JSONResponse{notFound()}, nil
	}
	if err != nil {
		return nil, err
	}
	// A ticket already sent belongs to its new holder, who sends it on with their own link.
	if !transferable(t, row.EventEndsAt) || t.HolderEmail != nil {
		return TransferOrderTicket409JSONResponse(notTransferable), nil
	}
	token, err := transfer(ctx, q, t, r)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	s.sendTransferredTicket(ctx, t.ID, row.Order.Name, token)

	event := db.Event{Slug: row.EventSlug, Name: row.EventName, StartsAt: row.EventStartsAt, EndsAt: row.EventEndsAt, TimeZone: row.EventTimeZone,
		TicketKeySeed: row.EventTicketKeySeed}
	out, err := s.orderOut(ctx, row.Order, event, row.VenueCountry)
	if err != nil {
		return nil, err
	}
	return TransferOrderTicket200JSONResponse(out), nil
}

func (s *Server) GetHeldTicket(ctx context.Context, request GetHeldTicketRequestObject) (GetHeldTicketResponseObject, error) {
	q := s.queries()
	id, err := q.TicketIDByHolderToken(ctx, auth.HashToken(request.Token))
	if isNoRows(err) {
		return GetHeldTicket404JSONResponse{notFound()}, nil
	}
	if err != nil {
		return nil, err
	}
	d, err := q.GetTicketDetails(ctx, id)
	if err != nil {
		return nil, err
	}
	out := HeldTicket{Id: d.Ticket.ID, Name: d.TicketTypeName, Status: HeldTicketStatus(d.Ticket.Status), HolderName: *d.Ticket.HolderName}
	out.Seat, _ = ticketSeat(d.SectionName, d.SeatRow, d.SeatNumber, d.SeatKind)
	out.Event.Slug, out.Event.Name, out.Event.StartsAt, out.Event.EndsAt, out.Event.TimeZone = d.EventSlug, d.EventName, d.EventStartsAt, d.EventEndsAt, d.EventTimeZone
	if d.Ticket.Status == "valid" {
		code, err := s.ticketCode(d)
		if err != nil {
			return nil, err
		}
		out.Code = &code
	}
	return GetHeldTicket200JSONResponse(out), nil
}

func (s *Server) TransferHeldTicket(ctx context.Context, request TransferHeldTicketRequestObject) (TransferHeldTicketResponseObject, error) {
	r, fields := checkRecipient(request.Body)
	if len(fields) > 0 {
		return TransferHeldTicket422JSONResponse{invalid(fields)}, nil
	}
	allowed, err := s.OrderLimit.Allow(ctx, "transfers:"+clientIP(ctx))
	if err != nil {
		return nil, err
	}
	if !allowed {
		return TransferHeldTicket429JSONResponse{tooMany()}, nil
	}

	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	t, err := q.LockHeldTicket(ctx, auth.HashToken(request.Token))
	if isNoRows(err) {
		return TransferHeldTicket404JSONResponse{notFound()}, nil
	}
	if err != nil {
		return nil, err
	}
	d, err := q.GetTicketDetails(ctx, t.ID)
	if err != nil {
		return nil, err
	}
	if !transferable(t, d.EventEndsAt) {
		return TransferHeldTicket409JSONResponse(notTransferable), nil
	}
	token, err := transfer(ctx, q, t, r)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	s.sendTransferredTicket(ctx, t.ID, *t.HolderName, token)
	return TransferHeldTicket204Response{}, nil
}

// ticketCode signs a ticket's current version, with its seat.
func (s *Server) ticketCode(d db.GetTicketDetailsRow) (string, error) {
	t := d.Ticket
	seed, err := s.TicketKeys.Open(t.EventID, d.EventTicketKeySeed)
	if err != nil {
		return "", err
	}
	_, seat := ticketSeat(d.SectionName, d.SeatRow, d.SeatNumber, d.SeatKind)
	return tickets.Sign(seed, tickets.Ticket{ID: t.ID, EventID: t.EventID, TicketTypeID: t.TicketTypeID, Version: uint32(t.Version), Seat: seat}), nil
}

// sendTransferredTicket emails a ticket's new holder their link, with the ticket as a PDF. from is
// whoever sent it. A failure is logged: the transfer stands either way.
func (s *Server) sendTransferredTicket(ctx context.Context, ticketID uuid.UUID, from, token string) {
	d, err := s.queries().GetTicketDetails(ctx, ticketID)
	if err != nil {
		s.Log.Error("transfer email not sent", "ticket", ticketID, "err", err)
		return
	}
	code, err := s.ticketCode(d)
	if err != nil {
		s.Log.Error("transfer email not sent", "ticket", ticketID, "err", err)
		return
	}
	de := *d.Ticket.HolderLocale == "de"
	seat, _ := ticketSeat(d.SectionName, d.SeatRow, d.SeatNumber, d.SeatKind)
	pdf, err := ticketpdf.Render(ticketpdf.Doc{
		German: de, Event: d.EventName, When: formatWhen(d.EventStartsAt, d.EventTimeZone, de),
		Venue: d.VenueName + ", " + d.VenueAddress + ", " + d.VenueCity, Buyer: *d.Ticket.HolderName, Order: orderNumber(db.Order{ID: d.Ticket.OrderID}),
		Tickets: []ticketpdf.Ticket{{Name: d.TicketTypeName, Code: code, Seat: pdfSeat(seat)}},
	})
	if err != nil {
		s.Log.Error("ticket PDF not attached", "ticket", ticketID, "err", err)
		pdf = nil
	}
	s.send(ctx, transferEmail(d, from, s.WebURL, token, pdf))
}

// ticketNumber is a ticket's short number, as an order's is.
func ticketNumber(t db.Ticket) string {
	return strings.ToUpper(t.ID.String()[:8])
}

// transferEmail gives a ticket's new holder their link, in their language.
func transferEmail(d db.GetTicketDetailsRow, from, webURL, token string, pdf []byte) mail.Message {
	t := d.Ticket
	de := *t.HolderLocale == "de"
	link := webURL + "/" + *t.HolderLocale + "/tickets/" + url.PathEscape(token)
	when := formatWhen(d.EventStartsAt, d.EventTimeZone, de)
	var m mail.Message
	if de {
		attached := ""
		if pdf != nil {
			attached = "Das Ticket hängt auch als PDF an.\n\n"
		}
		m = mail.Message{To: *t.HolderEmail, Subject: fmt.Sprintf("%s hat Ihnen ein Ticket für %s geschickt", from, d.EventName), Body: fmt.Sprintf(
			"Hallo %s,\n\n%s hat Ihnen ein Ticket geschickt.\n\n%s\n%s\n%s, %s, %s\n\nIhr Ticket mit dem Einlasscode finden Sie hier:\n\n%s\n\n%sGeben Sie den Link nicht weiter: Wer ihn hat, kann das Ticket nutzen. Sie können das Ticket dort auch an jemand anderen weiterschicken.\n\nDoorline",
			*t.HolderName, from, d.TicketTypeName, when, d.VenueName, d.VenueAddress, d.VenueCity, link, attached)}
	} else {
		attached := ""
		if pdf != nil {
			attached = "It's attached as a PDF too.\n\n"
		}
		m = mail.Message{To: *t.HolderEmail, Subject: fmt.Sprintf("%s sent you a ticket for %s", from, d.EventName), Body: fmt.Sprintf(
			"Hi %s,\n\n%s sent you a ticket.\n\n%s\n%s\n%s, %s, %s\n\nYour ticket and its entry code are here:\n\n%s\n\n%sDon't share the link: anyone who has it can use the ticket. You can also send the ticket on to someone else there.\n\nDoorline",
			*t.HolderName, from, d.TicketTypeName, when, d.VenueName, d.VenueAddress, d.VenueCity, link, attached)}
	}
	if pdf != nil {
		m.Attachments = []mail.Attachment{{Name: "doorline-ticket-" + ticketNumber(t) + ".pdf", ContentType: "application/pdf", Data: pdf}}
	}
	return m
}
