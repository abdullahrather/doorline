package httpapi

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/abdullahrather/doorline/server/internal/auth"
	"github.com/abdullahrather/doorline/server/internal/db"
)

// holdFor is how long a pending order keeps its tickets while the buyer pays.
const holdFor = 10 * time.Minute

// maxOrderLines is how many ticket types one order can have.
const maxOrderLines = 20

func (s *Server) CreateOrder(ctx context.Context, request CreateOrderRequestObject) (CreateOrderResponseObject, error) {
	in := request.Body
	email := normaliseEmail(in.Email)
	fields := map[string]string{}
	if !validEmail(email) {
		fields["email"] = "invalid"
	}
	name := strings.TrimSpace(in.Name)
	checkLine(fields, "name", name, 100, true)
	locale := En
	if in.Locale != nil {
		if !in.Locale.Valid() {
			fields["locale"] = "invalid"
		}
		locale = *in.Locale
	}
	wanted := map[uuid.UUID]int{}
	seatsFor := map[uuid.UUID][]uuid.UUID{}
	for _, item := range in.Items {
		if _, twice := wanted[item.TicketTypeId]; twice {
			fields["items"] = "invalid"
		}
		wanted[item.TicketTypeId] = item.Quantity
		if item.SeatIds != nil && len(*item.SeatIds) > 0 {
			seatsFor[item.TicketTypeId] = *item.SeatIds
		}
	}
	switch {
	case len(in.Items) == 0:
		fields["items"] = "required"
	case len(in.Items) > maxOrderLines:
		fields["items"] = "invalid"
	}
	if len(fields) > 0 {
		return CreateOrder422JSONResponse{invalid(fields)}, nil
	}

	allowed, err := s.OrderLimit.Allow(ctx, "orders:"+clientIP(ctx))
	if err != nil {
		return nil, err
	}
	if !allowed {
		return CreateOrder429JSONResponse{tooMany()}, nil
	}

	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	row, err := q.GetPublishedEvent(ctx, request.Slug)
	if isNoRows(err) {
		return CreateOrder404JSONResponse{notFound()}, nil
	}
	if err != nil {
		return nil, err
	}
	event, now := row.Event, time.Now()
	// Checked before the ticket types are locked, so a crowd waiting isn't kept from those let in.
	if ok, err := s.letIn(ctx, event, in.QueueToken); err != nil {
		return nil, err
	} else if !ok {
		return CreateOrder403JSONResponse{Code: "waiting_room", Message: "Join the waiting room first."}, nil
	}
	ticketTypes, err := q.LockTicketTypes(ctx, event.ID)
	if err != nil {
		return nil, err
	}
	taken, err := takenByType(ctx, q, event.ID)
	if err != nil {
		return nil, err
	}
	// The ticket types are locked, so the buyer's other orders can't change while this one is checked.
	had, err := q.BuyerTickets(ctx, db.BuyerTicketsParams{EventID: event.ID, Email: email})
	if err != nil {
		return nil, err
	}
	buyerHas := map[uuid.UUID]int64{}
	for _, h := range had {
		buyerHas[h.TicketTypeID] = h.Taken
	}
	sections, err := typeSections(ctx, q, event.ID)
	if err != nil {
		return nil, err
	}

	var total int64
	lines := make([]db.TicketType, 0, len(wanted))
	for _, t := range ticketTypes {
		quantity, ok := wanted[t.ID]
		if !ok {
			continue
		}
		delete(wanted, t.ID)
		key := t.ID.String()
		switch {
		case quantity < 1 || quantity > int(t.MaxPerOrder):
			fields[key] = "out_of_range"
		case t.MaxPerBuyer != nil && buyerHas[t.ID]+int64(quantity) > int64(*t.MaxPerBuyer):
			fields[key] = "buyer_limit"
		case salesStatus(t, event, now) != OnSale:
			fields[key] = "not_on_sale"
		case int64(t.Quantity)-taken[t.ID] < int64(quantity):
			fields[key] = "not_enough"
		case len(sections[t.ID]) > 0 && len(seatsFor[t.ID]) != quantity,
			len(sections[t.ID]) == 0 && len(seatsFor[t.ID]) > 0:
			fields[key] = "seats"
		}
		total += t.PriceMinor * int64(quantity)
		lines = append(lines, t)
	}
	for id := range wanted {
		fields[id.String()] = "not_found"
		delete(seatsFor, id)
	}
	if err := checkSeats(ctx, q, event.ID, sections, seatsFor, fields); err != nil {
		return nil, err
	}
	var promo *db.PromoCode
	var discount int64
	if in.PromoCode != nil && normalisePromoCode(*in.PromoCode) != "" {
		// The event's ticket types are locked, so no other order for the event can take its last use meanwhile.
		p, err := q.GetPromoCodeByCode(ctx, db.GetPromoCodeByCodeParams{EventID: event.ID, Code: normalisePromoCode(*in.PromoCode)})
		switch {
		case isNoRows(err) || err == nil && p.EndsAt != nil && !p.EndsAt.After(now):
			fields["promo_code"] = "not_found"
		case err != nil:
			return nil, err
		default:
			uses, err := q.CountPromoCodeUses(ctx, &p.ID)
			if err != nil {
				return nil, err
			}
			if p.MaxUses != nil && uses >= *p.MaxUses {
				fields["promo_code"] = "used_up"
			} else {
				promo, discount = &p, discountFor(p, total)
			}
		}
	}
	if len(fields) > 0 {
		return CreateOrder422JSONResponse{invalid(fields)}, nil
	}
	total -= discount
	included := !taxAdded(row.Venue.Country)
	tax := taxOn(total, event.TaxRatePpm, included)
	if !included {
		total += tax
	}

	token, hash, err := auth.NewToken()
	if err != nil {
		return nil, err
	}
	params := db.CreateOrderParams{
		EventID: event.ID, TokenHash: hash, Email: email, Name: name, Locale: string(locale),
		Currency: event.Currency, TotalMinor: total, Status: "pending", ExpiresAt: now.Add(holdFor), DiscountMinor: discount,
		TaxRatePpm: event.TaxRatePpm, TaxMinor: tax, TaxIncluded: included,
	}
	if promo != nil {
		params.PromoCodeID = &promo.ID
	}
	// Nothing to pay, so nothing to hold.
	if total == 0 {
		params.Status, params.ConfirmedAt = "confirmed", &now
	}
	order, err := q.CreateOrder(ctx, params)
	if err != nil {
		return nil, err
	}
	for _, t := range lines {
		err := q.AddOrderItem(ctx, db.AddOrderItemParams{OrderID: order.ID, TicketTypeID: t.ID, Quantity: int32(in.quantityOf(t.ID)), PriceMinor: t.PriceMinor})
		if err != nil {
			return nil, err
		}
	}
	if len(seatsFor) > 0 {
		claim := db.ClaimSeatsParams{EventID: event.ID, OrderID: order.ID}
		for typeID, seats := range seatsFor {
			for _, seat := range seats {
				claim.SeatIds = append(claim.SeatIds, seat)
				claim.TicketTypeIds = append(claim.TicketTypeIds, typeID)
			}
		}
		if err := q.ClaimSeats(ctx, claim); err != nil {
			return nil, err
		}
	}
	if order.Status == "confirmed" {
		if err := q.IssueTickets(ctx, order.ID); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	s.changed(ctx, event.ID)
	if order.Status == "confirmed" {
		s.sendReceipt(ctx, order.ID, token)
	}
	out, err := s.orderOut(ctx, order, row.Event, row.Venue.Country)
	if err != nil {
		return nil, err
	}
	return CreateOrder201JSONResponse{Token: token, Order: out}, nil
}

// sendReceipt emails the receipt for a confirmed order, with a link that opens it with token.
// A failure is logged: the order stands either way.
func (s *Server) sendReceipt(ctx context.Context, orderID uuid.UUID, token string) {
	q := s.queries()
	r, err := q.GetOrderForReceipt(ctx, orderID)
	if err != nil {
		s.Log.Error("receipt not sent", "order", orderID, "err", err)
		return
	}
	items, err := q.ListOrderItems(ctx, orderID)
	if err != nil {
		s.Log.Error("receipt not sent", "order", orderID, "err", err)
		return
	}
	pdf, err := s.ticketsPDF(ctx, r)
	if err != nil {
		// The receipt still links the tickets on the order page.
		s.Log.Error("tickets PDF not attached", "order", orderID, "err", err)
	}
	s.send(ctx, receiptEmail(r, items, s.WebURL, token, pdf))
}

// sendRefundNotice tells the buyer that a late payment went back.
func (s *Server) sendRefundNotice(ctx context.Context, orderID uuid.UUID) {
	r, err := s.queries().GetOrderForReceipt(ctx, orderID)
	if err != nil {
		s.Log.Error("refund email not sent", "order", orderID, "err", err)
		return
	}
	s.send(ctx, refundEmail(r))
}

func (in *OrderInput) quantityOf(id uuid.UUID) int {
	for _, item := range in.Items {
		if item.TicketTypeId == id {
			return item.Quantity
		}
	}
	return 0
}

func (s *Server) GetOrder(ctx context.Context, request GetOrderRequestObject) (GetOrderResponseObject, error) {
	row, err := s.queries().GetOrderByToken(ctx, auth.HashToken(request.Token))
	if isNoRows(err) {
		return GetOrder404JSONResponse{notFound()}, nil
	}
	if err != nil {
		return nil, err
	}
	event := db.Event{Slug: row.EventSlug, Name: row.EventName, StartsAt: row.EventStartsAt, EndsAt: row.EventEndsAt, TimeZone: row.EventTimeZone,
		TicketKeySeed: row.EventTicketKeySeed}
	out, err := s.orderOut(ctx, row.Order, event, row.VenueCountry)
	if err != nil {
		return nil, err
	}
	return GetOrder200JSONResponse(out), nil
}

// takenByType counts each ticket type's tickets that are confirmed or still held.
func takenByType(ctx context.Context, q *db.Queries, eventID uuid.UUID) (map[uuid.UUID]int64, error) {
	rows, err := q.TakenTickets(ctx, eventID)
	if err != nil {
		return nil, err
	}
	taken := make(map[uuid.UUID]int64, len(rows))
	for _, r := range rows {
		taken[r.TicketTypeID] = r.Taken
	}
	return taken, nil
}

// orderStatus tells a pending order whose hold has run out apart from one still holding its tickets.
func orderStatus(o db.Order, now time.Time) OrderStatus {
	switch {
	case o.Status == "confirmed":
		return Confirmed
	case o.Status == "refunded":
		return Refunded
	case !now.Before(o.ExpiresAt):
		return Expired
	}
	return Pending
}

func (s *Server) orderOut(ctx context.Context, o db.Order, e db.Event, country string) (Order, error) {
	items, err := s.queries().ListOrderItems(ctx, o.ID)
	if err != nil {
		return Order{}, err
	}
	out := Order{
		Id: o.ID, Status: orderStatus(o, time.Now()), Email: o.Email, Name: o.Name, Currency: o.Currency,
		TotalMinor: o.TotalMinor, DiscountMinor: o.DiscountMinor, RefundedMinor: o.RefundedMinor, ExpiresAt: o.ExpiresAt, CreatedAt: o.CreatedAt,
		TaxMinor: o.TaxMinor, TaxRatePpm: int(o.TaxRatePpm), TaxIncluded: o.TaxIncluded,
	}
	if o.PromoCodeID != nil {
		promo, err := s.queries().GetPromoCode(ctx, *o.PromoCodeID)
		if err != nil {
			return Order{}, err
		}
		out.PromoCode = &promo.Code
	}
	out.Event.Slug, out.Event.Name, out.Event.StartsAt, out.Event.EndsAt, out.Event.TimeZone = e.Slug, e.Name, e.StartsAt, e.EndsAt, e.TimeZone
	out.Event.Country = country
	for _, item := range items {
		out.Items = append(out.Items, struct {
			Name         string    `json:"name"`
			PriceMinor   int64     `json:"price_minor"`
			Quantity     int       `json:"quantity"`
			TicketTypeId uuid.UUID `json:"ticket_type_id"`
		}{item.Name, item.PriceMinor, int(item.Quantity), item.TicketTypeID})
	}
	if out.Items == nil {
		return Order{}, fmt.Errorf("order %s has no items", o.ID)
	}
	if out.Seats, err = s.orderSeats(ctx, o.ID); err != nil {
		return Order{}, err
	}
	if out.Tickets, out.SentTickets, err = s.orderTickets(ctx, o, e.TicketKeySeed); err != nil {
		return Order{}, err
	}
	return out, nil
}
