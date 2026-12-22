package httpapi

import (
	"context"
	"io"
	"net/http"
	"time"

	"github.com/google/uuid"

	"github.com/abdullahrather/doorline/server/internal/auth"
	"github.com/abdullahrather/doorline/server/internal/db"
)

// Payments takes payments for orders: Stripe, or a fake in tests.
type Payments interface {
	// Start begins paying amount for an order; asking twice for one order gives the same payment.
	Start(ctx context.Context, orderID uuid.UUID, amountMinor int64, currency string) (intentID, clientSecret string, err error)
	// ClientSecret gives the client secret of a payment started before.
	ClientSecret(ctx context.Context, intentID string) (string, error)
	// Refund sends amount of a payment back; asking again with the same key refunds once.
	Refund(ctx context.Context, intentID string, amountMinor int64, key string) error
	// Event reads a webhook call after checking its signature.
	Event(payload []byte, signature string) (eventID, eventType, intentID string, err error)
}

func (s *Server) StartPayment(ctx context.Context, request StartPaymentRequestObject) (StartPaymentResponseObject, error) {
	q := s.queries()
	row, err := q.GetOrderByToken(ctx, auth.HashToken(request.Token))
	if isNoRows(err) {
		return StartPayment404JSONResponse{notFound()}, nil
	}
	if err != nil {
		return nil, err
	}
	if s.Payments == nil {
		return StartPayment503JSONResponse{Code: "payments_unavailable", Message: "This server takes no payments."}, nil
	}
	order := row.Order
	if orderStatus(order, time.Now()) != Pending || order.TotalMinor == 0 {
		return StartPayment409JSONResponse{Code: "not_payable", Message: "This order can't be paid."}, nil
	}
	if order.PaymentIntentID != nil {
		secret, err := s.Payments.ClientSecret(ctx, *order.PaymentIntentID)
		if err != nil {
			return nil, err
		}
		return StartPayment200JSONResponse{ClientSecret: secret}, nil
	}
	intentID, secret, err := s.Payments.Start(ctx, order.ID, order.TotalMinor, order.Currency)
	if err != nil {
		return nil, err
	}
	if err := q.SetPaymentIntent(ctx, db.SetPaymentIntentParams{ID: order.ID, PaymentIntentID: &intentID}); err != nil {
		return nil, err
	}
	return StartPayment200JSONResponse{ClientSecret: secret}, nil
}

// stripeWebhook takes Stripe's calls about payments. Stripe calls again until it gets a 2xx, and
// each event is handled once.
func (s *Server) stripeWebhook(w http.ResponseWriter, r *http.Request) {
	if s.Payments == nil {
		writeError(w, http.StatusServiceUnavailable, "payments_unavailable", "This server takes no payments.", nil)
		return
	}
	payload, err := io.ReadAll(r.Body)
	if err != nil {
		writeError(w, http.StatusRequestEntityTooLarge, "too_large", "The request body is too large.", nil)
		return
	}
	eventID, eventType, intentID, err := s.Payments.Event(payload, r.Header.Get("Stripe-Signature"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_signature", "The signature doesn't match.", nil)
		return
	}
	if err := s.handleStripeEvent(r.Context(), eventID, eventType, intentID); err != nil {
		s.Log.Error("stripe webhook failed", "event", eventID, "type", eventType, "err", err)
		writeError(w, http.StatusInternalServerError, "internal", "Something went wrong.", nil)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleStripeEvent(ctx context.Context, eventID, eventType, intentID string) error {
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	first, err := q.RecordStripeEvent(ctx, db.RecordStripeEventParams{ID: eventID, Type: eventType})
	if err != nil {
		return err
	}
	if first == 0 || eventType != "payment_intent.succeeded" {
		return tx.Commit(ctx)
	}
	order, err := q.LockOrderByPaymentIntent(ctx, &intentID)
	if isNoRows(err) {
		// A payment this server didn't start, such as one from the Stripe dashboard.
		return tx.Commit(ctx)
	}
	if err != nil {
		return err
	}
	if order.Status != "pending" {
		return tx.Commit(ctx)
	}
	keep, err := stillHeld(ctx, q, order)
	if err != nil {
		return err
	}
	if !keep || order.Email == "" {
		// Paid after the hold ran out, and the tickets went to someone else or the buyer's details
		// are erased, so nobody could get them.
		if err := s.Payments.Refund(ctx, intentID, order.TotalMinor, "refund-"+intentID); err != nil {
			return err
		}
		if err := q.MarkOrderRefunded(ctx, order.ID); err != nil {
			return err
		}
		if err := tx.Commit(ctx); err != nil {
			return err
		}
		s.sendRefundNotice(ctx, order.ID)
		return nil
	}
	if err := q.ConfirmOrder(ctx, order.ID); err != nil {
		return err
	}
	if err := q.IssueTickets(ctx, order.ID); err != nil {
		return err
	}
	// The buyer's first token is only kept as a hash, so the receipt gets a token of its own.
	token, hash, err := auth.NewToken()
	if err != nil {
		return err
	}
	if err := q.SetReceiptToken(ctx, db.SetReceiptTokenParams{ID: order.ID, ReceiptTokenHash: hash}); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	s.changed(ctx, order.EventID)
	s.sendReceipt(ctx, order.ID, token)
	return nil
}

// stillHeld reports whether a paid order can have its tickets: its hold is running, or the tickets
// it held, seats included, are still free.
func stillHeld(ctx context.Context, q *db.Queries, order db.Order) (bool, error) {
	if time.Now().Before(order.ExpiresAt) {
		return true, nil
	}
	ticketTypes, err := q.LockTicketTypes(ctx, order.EventID)
	if err != nil {
		return false, err
	}
	rows, err := q.TakenTicketsBesides(ctx, db.TakenTicketsBesidesParams{EventID: order.EventID, ID: order.ID})
	if err != nil {
		return false, err
	}
	taken := map[uuid.UUID]int64{}
	for _, r := range rows {
		taken[r.TicketTypeID] = r.Taken
	}
	quantity := map[uuid.UUID]int64{}
	for _, t := range ticketTypes {
		quantity[t.ID] = int64(t.Quantity)
	}
	items, err := q.ListOrderItems(ctx, order.ID)
	if err != nil {
		return false, err
	}
	for _, item := range items {
		if quantity[item.TicketTypeID]-taken[item.TicketTypeID] < int64(item.Quantity) {
			return false, nil
		}
	}
	return seatsStillHeld(ctx, q, order.ID)
}
