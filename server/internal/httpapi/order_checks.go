package httpapi

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/google/uuid"

	"github.com/abdullahrather/doorline/server/internal/ai"
	"github.com/abdullahrather/doorline/server/internal/db"
)

const orderCheckInstructions = `You help an event organiser decide whether a group of ticket orders needs a closer look. A fixed rule found the group. You get its figures, without the buyers' names or addresses, which the organiser sees next to your text.

- Use only these figures. Never state or suggest that anyone cheated or did something illegal: the rule can't know that, and neither can you.
- "Sent on" means given to someone else through this shop, which every buyer may do with any number of tickets. Whether money changed hands isn't known, so don't say sold or resold. Addresses are email addresses.
- stands_out: what is unusual here, with the figures that show it, most telling first. Say plainly when it isn't much. Tickets over the limit per buyer are the strongest sign, because the organiser set that limit.
- harmless: the likeliest ways this came about with nothing wrong, for exactly this rule and these figures.
- check: what the organiser can look at in the orders or ask the buyer, and what they could then do. They can write to a buyer by email and refund a paid order in full, which cancels its tickets. They can't block a buyer or cancel a free order here. Doing nothing is an answer too.
- Each one is one to three short sentences to the organiser, in %s. Don't repeat between them. Plain text without Markdown.`

var orderCheckSchema = map[string]any{
	"type":                 "object",
	"additionalProperties": false,
	"required":             []string{"stands_out", "harmless", "check"},
	"properties": map[string]any{
		"stands_out": map[string]any{"type": "string"},
		"harmless":   map[string]any{"type": "string"},
		"check":      map[string]any{"type": "string"},
	},
}

// maxCheckedOrders is how many of a group's orders are listed.
const maxCheckedOrders = 20

// ListOrderChecks finds orders a person may want to look at. Nothing happens to them.
func (s *Server) ListOrderChecks(ctx context.Context, request ListOrderChecksRequestObject) (ListOrderChecksResponseObject, error) {
	event, status, err := s.editableEvent(ctx, request.OrganisationId, request.EventId)
	if err != nil {
		return nil, err
	}
	switch status {
	case eventNotFound:
		return ListOrderChecks404JSONResponse{notFound()}, nil
	case eventForbidden:
		return ListOrderChecks403JSONResponse{forbidden()}, nil
	}
	checks, err := s.orderChecks(ctx, event)
	if err != nil {
		return nil, err
	}
	return ListOrderChecks200JSONResponse(checks), nil
}

func (s *Server) orderChecks(ctx context.Context, event db.Event) ([]OrderCheck, error) {
	q := s.queries()
	rows, err := q.OrderChecks(ctx, event.ID)
	if err != nil {
		return nil, err
	}
	listed := func(r db.OrderChecksRow) []uuid.UUID { return r.OrderIds[:min(len(r.OrderIds), maxCheckedOrders)] }
	var ids []uuid.UUID
	for _, r := range rows {
		ids = append(ids, listed(r)...)
	}
	orders, err := q.CheckedOrders(ctx, ids)
	if err != nil {
		return nil, err
	}
	byID := map[uuid.UUID]CheckedOrder{}
	for _, o := range orders {
		byID[o.ID] = CheckedOrder{Id: o.ID, Name: o.Name, Email: o.Email, Tickets: o.Tickets, SentOn: o.SentOn, CreatedAt: o.CreatedAt}
	}
	checks := make([]OrderCheck, 0, len(rows))
	for _, r := range rows {
		check := OrderCheck{
			Id: r.ID, Signal: OrderCheckSignal(r.Signal), OrderCount: int64(len(r.OrderIds)), Tickets: r.Tickets, SentOn: r.SentOn,
			Addresses: r.Addresses, FirstAt: r.FirstAt, LastAt: r.LastAt, OverLimit: []OverLimit{}, Orders: []CheckedOrder{},
		}
		for _, id := range listed(r) {
			if o, ok := byID[id]; ok { // refunded since otherwise
				check.Orders = append(check.Orders, o)
			}
		}
		over, err := q.OrdersOverBuyerLimit(ctx, r.OrderIds)
		if err != nil {
			return nil, err
		}
		for _, o := range over {
			check.OverLimit = append(check.OverLimit, OverLimit{Name: o.Name, MaxPerBuyer: int(o.MaxPerBuyer), Tickets: o.Tickets})
		}
		checks = append(checks, check)
	}
	return checks, nil
}

// ExplainOrderCheck puts a group of orders in words. It decides nothing.
func (s *Server) ExplainOrderCheck(ctx context.Context, request ExplainOrderCheckRequestObject) (ExplainOrderCheckResponseObject, error) {
	event, status, err := s.editableEvent(ctx, request.OrganisationId, request.EventId)
	if err != nil {
		return nil, err
	}
	switch status {
	case eventNotFound:
		return ExplainOrderCheck404JSONResponse{notFound()}, nil
	case eventForbidden:
		return ExplainOrderCheck403JSONResponse{forbidden()}, nil
	}
	if s.AI == nil {
		return ExplainOrderCheck503JSONResponse{aiOff()}, nil
	}
	languageName, known := languageNames[request.Body.Language]
	if !known {
		return ExplainOrderCheck422JSONResponse{invalid(map[string]string{"language": "invalid"})}, nil
	}
	checks, err := s.orderChecks(ctx, event)
	if err != nil {
		return nil, err
	}
	i := slices.IndexFunc(checks, func(c OrderCheck) bool { return c.Id == request.CheckId })
	if i < 0 {
		return ExplainOrderCheck404JSONResponse{notFound()}, nil
	}
	allowed, err := s.AILimit.Allow(ctx, "ai:"+event.OrganisationID.String())
	if err != nil {
		return nil, err
	}
	if !allowed {
		return ExplainOrderCheck429JSONResponse{tooMany()}, nil
	}
	figures, err := orderCheckForModel(checks[i], event)
	if err != nil {
		return nil, err
	}
	var text OrderCheckExplanation
	err = s.AI.Ask(ctx, ai.Question{
		System: fmt.Sprintf(orderCheckInstructions, languageName),
		User:   figures,
		Name:   "order_check",
		Schema: orderCheckSchema,
	}, &text)
	if err == nil {
		text.StandsOut, text.Harmless, text.Check = strings.TrimSpace(text.StandsOut), strings.TrimSpace(text.Harmless), strings.TrimSpace(text.Check)
		if text.StandsOut == "" || text.Harmless == "" || text.Check == "" {
			err = fmt.Errorf("%w: a part is empty", ai.ErrBadAnswer)
		}
	}
	if errors.Is(err, ai.ErrRefused) {
		return ExplainOrderCheck422JSONResponse{invalid(map[string]string{"explanation": "refused"})}, nil
	}
	if err != nil {
		s.Log.Warn("order check explanation failed", "err", err)
		return ExplainOrderCheck503JSONResponse{aiUnavailable()}, nil
	}
	return ExplainOrderCheck200JSONResponse(text), nil
}

var orderCheckRules = map[OrderCheckSignal]string{
	SameMailbox: "The orders' email addresses are written differently but deliver to one mailbox, for example with a plus and a label, or with dots in a Gmail address. A limit per buyer counts them as different buyers.",
	SameName:    "The orders have the same buyer's name, with at least three different mailboxes. A limit per buyer counts them as different buyers.",
	AllSentOn:   "One buyer has sent every ticket they bought on to other people, at least four tickets.",
}

// orderCheckForModel is the group's figures. Nothing in it says who the buyers are.
func orderCheckForModel(c OrderCheck, event db.Event) (string, error) {
	orders := make([]map[string]any, 0, len(c.Orders))
	for _, o := range c.Orders {
		orders = append(orders, map[string]any{"at": venueTime(o.CreatedAt, event), "tickets": o.Tickets, "sent_on": o.SentOn})
	}
	return asText(map[string]any{
		"rule": orderCheckRules[c.Signal], "event_starts": venueTime(event.StartsAt, event),
		"orders": c.OrderCount, "different_email_addresses": c.Addresses, "tickets": c.Tickets, "tickets_sent_on_to_others": c.SentOn,
		"ticket_types_over_the_limit_per_buyer": c.OverLimit, "first_orders": orders,
	})
}
