package httpapi

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/abdullahrather/doorline/server/internal/db"
)

// An event's orders for its organisers, and refunds of them.

// orderPage is how many orders the order list answers with at a time.
const orderPage = 50

func (s *Server) ListEventOrders(ctx context.Context, request ListEventOrdersRequestObject) (ListEventOrdersResponseObject, error) {
	_, found, err := s.membership(ctx, request.OrganisationId)
	if err != nil {
		return nil, err
	}
	if !found {
		return ListEventOrders404JSONResponse{notFound()}, nil
	}
	q := s.queries()
	event, err := q.GetEvent(ctx, db.GetEventParams{OrganisationID: request.OrganisationId, ID: request.EventId})
	if isNoRows(err) {
		return ListEventOrders404JSONResponse{notFound()}, nil
	}
	if err != nil {
		return nil, err
	}
	query := ""
	if request.Params.Q != nil {
		query = strings.TrimSpace(*request.Params.Q)
	}
	orders, err := q.ListEventOrders(ctx, db.ListEventOrdersParams{EventID: event.ID, After: request.Params.After, Query: likeEscape(query), Max: orderPage + 1})
	if err != nil {
		return nil, err
	}
	page := EventOrderPage{Orders: []EventOrder{}}
	if len(orders) > orderPage {
		orders = orders[:orderPage]
		page.Next = &orders[orderPage-1].ID
	}
	ids := make([]uuid.UUID, 0, len(orders))
	for _, o := range orders {
		ids = append(ids, o.ID)
	}
	items, err := q.ListEventOrderItems(ctx, ids)
	if err != nil {
		return nil, err
	}
	codes, err := q.ListPromoCodes(ctx, event.ID)
	if err != nil {
		return nil, err
	}
	codeOf := map[uuid.UUID]*string{}
	for _, c := range codes {
		codeOf[c.PromoCode.ID] = &c.PromoCode.Code
	}
	byOrder := map[uuid.UUID][]db.ListOrderItemsRow{}
	for _, item := range items {
		byOrder[item.OrderID] = append(byOrder[item.OrderID], db.ListOrderItemsRow{
			TicketTypeID: item.TicketTypeID, Name: item.Name, Quantity: item.Quantity, PriceMinor: item.PriceMinor,
		})
	}
	for _, o := range orders {
		var code *string
		if o.PromoCodeID != nil {
			code = codeOf[*o.PromoCodeID]
		}
		page.Orders = append(page.Orders, eventOrderOut(o, byOrder[o.ID], code))
	}
	return ListEventOrders200JSONResponse(page), nil
}

func (s *Server) RefundOrder(ctx context.Context, request RefundOrderRequestObject) (RefundOrderResponseObject, error) {
	event, status, err := s.editableEvent(ctx, request.OrganisationId, request.EventId)
	if err != nil {
		return nil, err
	}
	switch status {
	case eventNotFound:
		return RefundOrder404JSONResponse{notFound()}, nil
	case eventForbidden:
		return RefundOrder403JSONResponse{forbidden()}, nil
	}
	if s.Payments == nil {
		return RefundOrder503JSONResponse{Code: "payments_unavailable", Message: "This server takes no payments."}, nil
	}

	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	// Locked, so two refunds at once can't send back more than was paid.
	order, err := q.LockEventOrder(ctx, db.LockEventOrderParams{ID: request.OrderId, EventID: event.ID})
	if isNoRows(err) {
		return RefundOrder404JSONResponse{notFound()}, nil
	}
	if err != nil {
		return nil, err
	}
	left := order.TotalMinor - order.RefundedMinor
	if order.Status != "confirmed" || order.PaymentIntentID == nil || left <= 0 {
		return RefundOrder409JSONResponse{Code: "not_refundable", Message: "There is no payment left to refund."}, nil
	}
	amount := request.Body.AmountMinor
	if amount < 1 || amount > left {
		return RefundOrder422JSONResponse{invalid(map[string]string{"amount_minor": "out_of_range"})}, nil
	}
	// The key names this refund by what was refunded before it, so asking again after a failure
	// here can't refund twice.
	key := fmt.Sprintf("refund-%s-%d-%d", order.ID, order.RefundedMinor, amount)
	if err := s.Payments.Refund(ctx, *order.PaymentIntentID, amount, key); err != nil {
		return nil, err
	}
	order, err = q.AddRefund(ctx, db.AddRefundParams{ID: order.ID, AmountMinor: amount})
	if err != nil {
		return nil, err
	}
	if order.Status == "refunded" {
		if err := q.CancelOrderTickets(ctx, order.ID); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	s.changed(ctx, event.ID)
	s.sendRefundEmail(ctx, order.ID, amount)
	q = s.queries()
	items, err := q.ListOrderItems(ctx, order.ID)
	if err != nil {
		return nil, err
	}
	var code *string
	if order.PromoCodeID != nil {
		promo, err := q.GetPromoCode(ctx, *order.PromoCodeID)
		if err != nil {
			return nil, err
		}
		code = &promo.Code
	}
	return RefundOrder200JSONResponse(eventOrderOut(order, items, code)), nil
}

func eventOrderOut(o db.Order, items []db.ListOrderItemsRow, promoCode *string) EventOrder {
	out := EventOrder{
		Id: o.ID, Status: orderStatus(o, time.Now()), Email: o.Email, Name: o.Name, Currency: o.Currency,
		TotalMinor: o.TotalMinor, DiscountMinor: o.DiscountMinor, PromoCode: promoCode, RefundedMinor: o.RefundedMinor, CreatedAt: o.CreatedAt,
		TaxMinor: o.TaxMinor, TaxRatePpm: int(o.TaxRatePpm), TaxIncluded: o.TaxIncluded,
	}
	for _, item := range items {
		out.Items = append(out.Items, struct {
			Name         string    `json:"name"`
			PriceMinor   int64     `json:"price_minor"`
			Quantity     int       `json:"quantity"`
			TicketTypeId uuid.UUID `json:"ticket_type_id"`
		}{item.Name, item.PriceMinor, int(item.Quantity), item.TicketTypeID})
	}
	return out
}

// sendRefundEmail tells the buyer that an organiser sent amount back.
func (s *Server) sendRefundEmail(ctx context.Context, orderID uuid.UUID, amount int64) {
	r, err := s.queries().GetOrderForReceipt(ctx, orderID)
	if err != nil {
		s.Log.Error("refund email not sent", "order", orderID, "err", err)
		return
	}
	s.send(ctx, organiserRefundEmail(r, amount))
}
