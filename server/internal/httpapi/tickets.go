package httpapi

import (
	"context"
	"encoding/base64"

	"github.com/abdullahrather/doorline/server/internal/db"
	"github.com/abdullahrather/doorline/server/internal/ticketpdf"
	"github.com/abdullahrather/doorline/server/internal/tickets"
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
	key := base64.RawURLEncoding.EncodeToString(tickets.PublicKey(event.TicketKeySeed))
	return GetTicketKey200JSONResponse{Algorithm: Ed25519, PublicKey: key}, nil
}

// orderTickets lists an order's valid tickets, each with its code signed with the event's key.
func (s *Server) orderTickets(ctx context.Context, o db.Order, seed []byte) ([]Ticket, error) {
	rows, err := s.queries().ListOrderTickets(ctx, o.ID)
	if err != nil {
		return nil, err
	}
	out := make([]Ticket, 0, len(rows))
	for _, r := range rows {
		code := tickets.Sign(seed, tickets.Ticket{ID: r.ID, EventID: r.EventID, TicketTypeID: r.TicketTypeID, Version: uint32(r.Version)})
		out = append(out, Ticket{Id: r.ID, TicketTypeId: r.TicketTypeID, Name: r.TicketTypeName, Code: code})
	}
	return out, nil
}

// ticketsPDF draws a confirmed order's tickets for the receipt, in the buyer's language.
func (s *Server) ticketsPDF(ctx context.Context, r db.GetOrderForReceiptRow) ([]byte, error) {
	list, err := s.orderTickets(ctx, r.Order, r.EventTicketKeySeed)
	if err != nil {
		return nil, err
	}
	de := r.Order.Locale == "de"
	doc := ticketpdf.Doc{
		German: de, Event: r.EventName, When: formatWhen(r.EventStartsAt, r.EventTimeZone, de),
		Venue: r.VenueName + ", " + r.VenueAddress + ", " + r.VenueCity, Buyer: r.Order.Name, Order: orderNumber(r.Order),
	}
	for _, t := range list {
		doc.Tickets = append(doc.Tickets, ticketpdf.Ticket{Name: t.Name, Code: t.Code})
	}
	return ticketpdf.Render(doc)
}
