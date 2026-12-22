package httpapi

import (
	"context"
	"encoding/base64"
	"fmt"

	"github.com/abdullahrather/doorline/server/internal/db"
	"github.com/abdullahrather/doorline/server/internal/ticketpdf"
	"github.com/abdullahrather/doorline/server/internal/tickets"
	"github.com/google/uuid"
)

func (s *Server) GetTicketKey(ctx context.Context, request GetTicketKeyRequestObject) (GetTicketKeyResponseObject, error) {
	_, found, err := s.membership(ctx, request.OrganisationId)
	if err != nil {
		return nil, err
	}
	if !found {
		return GetTicketKey404JSONResponse{notFound()}, nil
	}
	event, err := s.queries().GetEvent(ctx, db.GetEventParams{OrganisationID: request.OrganisationId, ID: request.EventId})
	if isNoRows(err) {
		return GetTicketKey404JSONResponse{notFound()}, nil
	}
	if err != nil {
		return nil, err
	}
	key, err := s.ticketKey(event)
	if err != nil {
		return nil, err
	}
	return GetTicketKey200JSONResponse(key), nil
}

// ticketKey is the public half of an event's key, for scanners.
func (s *Server) ticketKey(event db.Event) (TicketKey, error) {
	seed, err := s.TicketKeys.Open(event.ID, event.TicketKeySeed)
	if err != nil {
		return TicketKey{}, err
	}
	return TicketKey{Algorithm: Ed25519, PublicKey: base64.RawURLEncoding.EncodeToString(tickets.PublicKey(seed))}, nil
}

// SealTicketKeys seals the events' keys that aren't sealed yet, once there is a secret, and checks
// that the ones already sealed open. Run it at start-up.
func (s *Server) SealTicketKeys(ctx context.Context) error {
	q := s.queries()
	sealed, err := q.GetSealedTicketKey(ctx)
	if err != nil && !isNoRows(err) {
		return err
	}
	if err == nil {
		if _, err := s.TicketKeys.Open(sealed.ID, sealed.TicketKeySeed); err != nil {
			return fmt.Errorf("TICKET_KEY_SECRET: %w", err)
		}
	}
	if !s.TicketKeys.Sealing() {
		return nil
	}
	rows, err := q.ListUnsealedTicketKeys(ctx)
	if err != nil {
		return err
	}
	for _, r := range rows {
		if err := q.SealTicketKey(ctx, db.SealTicketKeyParams{ID: r.ID, Seed: r.TicketKeySeed, Sealed: s.TicketKeys.Seal(r.ID, r.TicketKeySeed)}); err != nil {
			return err
		}
	}
	if len(rows) > 0 {
		s.Log.Info("sealed the events' ticket keys", "events", len(rows))
	}
	return nil
}

// sentTicket is one of an order's tickets that went to someone else.
type sentTicket = struct {
	Id     uuid.UUID `json:"id"`
	Name   string    `json:"name"`
	SentTo string    `json:"sent_to"`
}

// orderTickets lists an order's valid tickets: those still with the buyer, each with its code signed
// with the event's key, and those sent to someone else, without. storedSeed is the event's
// ticket_key_seed.
func (s *Server) orderTickets(ctx context.Context, o db.Order, storedSeed []byte) ([]Ticket, []sentTicket, error) {
	seed, err := s.TicketKeys.Open(o.EventID, storedSeed)
	if err != nil {
		return nil, nil, err
	}
	rows, err := s.queries().ListOrderTickets(ctx, o.ID)
	if err != nil {
		return nil, nil, err
	}
	mine, sent := make([]Ticket, 0, len(rows)), []sentTicket{}
	for _, r := range rows {
		if r.HolderEmail != nil {
			sent = append(sent, sentTicket{Id: r.ID, Name: r.TicketTypeName, SentTo: *r.HolderEmail})
			continue
		}
		apiSeat, seat := ticketSeat(r.SectionName, r.SeatRow, r.SeatNumber, r.SeatKind)
		code := tickets.Sign(seed, tickets.Ticket{ID: r.ID, EventID: r.EventID, TicketTypeID: r.TicketTypeID, Version: uint32(r.Version), Seat: seat})
		mine = append(mine, Ticket{Id: r.ID, TicketTypeId: r.TicketTypeID, Name: r.TicketTypeName, Code: code, Seat: apiSeat})
	}
	return mine, sent, nil
}

// ticketsPDF draws a confirmed order's tickets for the receipt, in the buyer's language.
func (s *Server) ticketsPDF(ctx context.Context, r db.GetOrderForReceiptRow) ([]byte, error) {
	list, _, err := s.orderTickets(ctx, r.Order, r.EventTicketKeySeed)
	if err != nil {
		return nil, err
	}
	de := r.Order.Locale == "de"
	doc := ticketpdf.Doc{
		German: de, Event: r.EventName, When: formatWhen(r.EventStartsAt, r.EventTimeZone, de),
		Venue: r.VenueName + ", " + r.VenueAddress + ", " + r.VenueCity, Buyer: r.Order.Name, Order: orderNumber(r.Order),
	}
	for _, t := range list {
		doc.Tickets = append(doc.Tickets, ticketpdf.Ticket{Name: t.Name, Code: t.Code, Seat: pdfSeat(t.Seat)})
	}
	return ticketpdf.Render(doc)
}

// pdfSeat is a ticket's seat as the PDF prints it; nil for a ticket without one.
func pdfSeat(seat *TicketSeat) *ticketpdf.Seat {
	if seat == nil {
		return nil
	}
	return &ticketpdf.Seat{Section: seat.Section, Row: seat.Row, Number: seat.Number, Kind: string(seat.Kind)}
}

func (s *Server) ListMyTickets(ctx context.Context, _ ListMyTicketsRequestObject) (ListMyTicketsResponseObject, error) {
	email := currentUser(ctx).Email
	rows, err := s.queries().ListAccountTickets(ctx, &email)
	if err != nil {
		return nil, err
	}
	out := make([]MyTicket, 0, len(rows))
	for _, r := range rows {
		t := r.Ticket
		seed, err := s.TicketKeys.Open(t.EventID, r.EventTicketKeySeed)
		if err != nil {
			return nil, err
		}
		apiSeat, seat := ticketSeat(r.SectionName, r.SeatRow, r.SeatNumber, r.SeatKind)
		m := MyTicket{Id: t.ID, Name: r.TicketTypeName, HolderName: r.Holder, Seat: apiSeat,
			Code: tickets.Sign(seed, tickets.Ticket{ID: t.ID, EventID: t.EventID, TicketTypeID: t.TicketTypeID, Version: uint32(t.Version), Seat: seat})}
		m.Event.Slug, m.Event.Name, m.Event.StartsAt, m.Event.EndsAt, m.Event.TimeZone = r.EventSlug, r.EventName, r.EventStartsAt, r.EventEndsAt, r.EventTimeZone
		m.Event.Venue.Name, m.Event.Venue.Address, m.Event.Venue.City = r.VenueName, r.VenueAddress, r.VenueCity
		out = append(out, m)
	}
	return ListMyTickets200JSONResponse(out), nil
}
