package httpapi

import (
	"context"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

// paidOrder orders quantity tickets of a ticket type and has Stripe confirm the payment.
func (a *testAPI) paidOrder(e saleEvent, ticketType, email string, quantity int) string {
	a.t.Helper()
	created := a.expect("POST", "/public/events/"+e.slug+"/orders", "", order(email, e.types[ticketType], quantity), 201)
	token, orderID := created["token"].(string), created["order"].(map[string]any)["id"].(string)
	a.expect("POST", "/public/orders/"+token+"/payment", "", nil, 200)
	if status := a.webhook("signed", "evt_"+orderID, "payment_intent.succeeded", "pi_"+orderID); status != 204 {
		a.t.Fatalf("webhook: status %d", status)
	}
	return orderID
}

func TestOrganisersRefundOrders(t *testing.T) {
	a := newTestAPI(t)
	stripe := &fakePayments{}
	a.server.Payments = stripe
	e := a.publishedEvent(
		map[string]any{"name": "Standing", "price_minor": 2500, "quantity": 2, "max_per_order": 2},
		map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 5, "max_per_order": 2},
	)
	orders := e.base + "/events/" + e.id + "/orders"
	orderID := a.paidOrder(e, "Standing", "ada@example.com", 2)
	refunds := orders + "/" + orderID + "/refunds"

	// Door staff see the orders but can't refund; people outside the organisation see nothing.
	door := a.signUpVerified("door@example.com", "door password")
	a.join(e.owner, strings.TrimPrefix(e.base, "/organisations/"), "door@example.com", door, "door_staff")
	if list := a.orderList(orders, door); len(list) != 1 || list[0]["id"] != orderID || list[0]["status"] != "confirmed" {
		t.Fatalf("list = %v", list)
	}
	a.expect("POST", refunds, door, map[string]any{"amount_minor": 100}, 403)
	stranger := a.signUpVerified("stranger@example.com", "stranger password")
	a.expect("GET", orders, stranger, nil, 404)
	a.expect("POST", refunds, stranger, map[string]any{"amount_minor": 100}, 404)

	for _, amount := range []int{0, -5, 5001} {
		if body := a.expect("POST", refunds, e.owner, map[string]any{"amount_minor": amount}, 422); body["fields"].(map[string]any)["amount_minor"] != "out_of_range" {
			t.Fatalf("%d: body = %v", amount, body)
		}
	}

	// Part of the money goes back; the tickets stay.
	got := a.expect("POST", refunds, e.owner, map[string]any{"amount_minor": 1000}, 200)
	if got["refunded_minor"] != float64(1000) || got["status"] != "confirmed" {
		t.Fatalf("got = %v", got)
	}
	if len(stripe.refunds) != 1 || stripe.refunds[0] != (refund{"pi_" + orderID, 1000, "refund-" + orderID + "-0-1000"}) {
		t.Fatalf("refunds = %+v", stripe.refunds)
	}
	sent := a.mail.to("ada@example.com")
	if last := sent[len(sent)-1]; last.Subject != "Erstattung für Summer Jazz" || !strings.Contains(last.Body, "10,00 EUR") || !strings.Contains(last.Body, "Tickets bleiben gültig") {
		t.Fatalf("mail = %+v", last)
	}
	if s := a.statuses(e.slug); s["Standing"] != "sold_out" {
		t.Fatalf("statuses = %v", s)
	}

	// More than is left is refused; the rest cancels the tickets and frees them.
	a.expect("POST", refunds, e.owner, map[string]any{"amount_minor": 4001}, 422)
	got = a.expect("POST", refunds, e.owner, map[string]any{"amount_minor": 4000}, 200)
	if got["refunded_minor"] != float64(5000) || got["status"] != "refunded" {
		t.Fatalf("got = %v", got)
	}
	sent = a.mail.to("ada@example.com")
	if last := sent[len(sent)-1]; !strings.Contains(last.Body, "40,00 EUR") || !strings.Contains(last.Body, "Tickets sind storniert") {
		t.Fatalf("mail = %+v", last)
	}
	if s := a.statuses(e.slug); s["Standing"] != "on_sale" {
		t.Fatalf("statuses = %v", s)
	}
	if body := a.expect("POST", refunds, e.owner, map[string]any{"amount_minor": 1}, 409); errorCode(body) != "not_refundable" {
		t.Fatalf("body = %v", body)
	}
	if list := a.orderList(orders, e.owner); len(list) != 1 || list[0]["refunded_minor"] != float64(5000) || list[0]["status"] != "refunded" {
		t.Fatalf("list = %v", list)
	}

	// Unpaid and free orders have nothing to refund; unpaid ones aren't listed.
	unpaid := a.expect("POST", "/public/events/"+e.slug+"/orders", "", order("bea@example.com", e.types["Standing"], 1), 201)["order"].(map[string]any)["id"].(string)
	a.expect("POST", orders+"/"+unpaid+"/refunds", e.owner, map[string]any{"amount_minor": 100}, 409)
	free := a.expect("POST", "/public/events/"+e.slug+"/orders", "", order("cem@example.com", e.types["Guest list"], 1), 201)["order"].(map[string]any)["id"].(string)
	a.expect("POST", orders+"/"+free+"/refunds", e.owner, map[string]any{"amount_minor": 1}, 409)
	if list := a.orderList(orders, e.owner); len(list) != 2 || list[0]["id"] != free {
		t.Fatalf("newest first, without the unpaid order: %v", list)
	}
	a.expect("POST", orders+"/"+e.id+"/refunds", e.owner, map[string]any{"amount_minor": 1}, 404)
}

// orderList is the first page of an event's orders.
func (a *testAPI) orderList(path, token string) []map[string]any {
	a.t.Helper()
	var found []map[string]any
	for _, o := range a.expect("GET", path, token, nil, 200)["orders"].([]any) {
		found = append(found, o.(map[string]any))
	}
	return found
}

func TestOrderListSearchesAndPages(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 200, "max_per_order": 4})
	list := e.base + "/events/" + e.id + "/orders"
	a.manyTickets(e, 2*orderPage+1) // all placed at the same moment
	a.expect("POST", "/public/events/"+e.slug+"/orders", "", buyer("Mia 100% Hoffmann", "mia_h@example.com", e.types["Guest list"], 2), 201)

	seen := map[string]bool{}
	var sizes []int
	for next := ""; ; {
		page := a.expect("GET", list+next, e.owner, nil, 200)
		orders := page["orders"].([]any)
		sizes = append(sizes, len(orders))
		for _, o := range orders {
			seen[o.(map[string]any)["id"].(string)] = true
		}
		if page["next"] == nil {
			break
		}
		next = "?after=" + page["next"].(string)
	}
	if !slices.Equal(sizes, []int{orderPage, orderPage, 2}) || len(seen) != 2*orderPage+2 {
		t.Errorf("pages of %v, %d different orders", sizes, len(seen))
	}

	// % and _ are themselves, not wildcards.
	for q, want := range map[string]int{"HOFF": 1, "mia_h%40": 1, "%25": 1, "gu_st": 0, "guest": orderPage} {
		if got := a.orderList(list+"?q="+q, e.owner); len(got) != want {
			t.Errorf("search for %s: %d orders, want %d", q, len(got), want)
		}
	}
	if got := a.orderList(list+"?q=hoff", e.owner)[0]["items"].([]any); len(got) != 1 || got[0].(map[string]any)["quantity"] != float64(2) {
		t.Errorf("items = %v", got)
	}
	if got := a.orderList(list+"?after="+e.id, e.owner); len(got) != 0 {
		t.Errorf("after something that isn't an order of the event: %v", got)
	}
}

func TestFailedRefundsChangeNothing(t *testing.T) {
	a := newTestAPI(t)
	stripe := &fakePayments{}
	a.server.Payments = stripe
	e := a.publishedEvent(map[string]any{"name": "Standing", "price_minor": 2500, "quantity": 5, "max_per_order": 2})
	orderID := a.paidOrder(e, "Standing", "ada@example.com", 2)
	refunds := e.base + "/events/" + e.id + "/orders/" + orderID + "/refunds"

	stripe.refuseRefund = true
	a.expect("POST", refunds, e.owner, map[string]any{"amount_minor": 1000}, 500)
	var refunded int64
	if err := a.pool.QueryRow(context.Background(), "SELECT refunded_minor FROM orders WHERE id = $1", orderID).Scan(&refunded); err != nil || refunded != 0 {
		t.Fatalf("refunded = %d, %v", refunded, err)
	}
	if sent := a.mail.to("ada@example.com"); len(sent) != 1 {
		t.Fatalf("only the receipt: %+v", sent)
	}

	a.server.Payments = nil
	if body := a.expect("POST", refunds, e.owner, map[string]any{"amount_minor": 1000}, 503); errorCode(body) != "payments_unavailable" {
		t.Fatalf("body = %v", body)
	}
}

func TestTwoRefundsAtOnceSendBackNoMoreThanWasPaid(t *testing.T) {
	a := newTestAPI(t)
	stripe := &fakePayments{}
	a.server.Payments = stripe
	e := a.publishedEvent(map[string]any{"name": "Standing", "price_minor": 2500, "quantity": 5, "max_per_order": 2})
	orderID := a.paidOrder(e, "Standing", "ada@example.com", 2)
	refunds := e.base + "/events/" + e.id + "/orders/" + orderID + "/refunds"

	// Hold the order, so both refunds are under way at once before either can finish.
	ctx := t.Context()
	tx, err := a.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, "SELECT 1 FROM orders WHERE id = $1 FOR UPDATE", orderID); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	statuses := make([]int, 2)
	for i := range statuses {
		wg.Go(func() {
			statuses[i], _ = a.send("POST", refunds, e.owner, map[string]any{"amount_minor": 3000})
		})
	}
	time.Sleep(300 * time.Millisecond)
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	wg.Wait()
	if statuses[0]+statuses[1] != 200+422 || statuses[0] != 200 && statuses[0] != 422 {
		t.Fatalf("statuses = %v, want one 200 and one 422", statuses)
	}
	if len(stripe.refunds) != 1 {
		t.Fatalf("refunds = %+v", stripe.refunds)
	}
}
