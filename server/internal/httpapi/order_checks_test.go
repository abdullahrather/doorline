package httpapi

import (
	"context"
	"strings"
	"testing"

	"github.com/abdullahrather/doorline/server/internal/ai"
)

// buy orders quantity tickets of the only type as name and returns the order's token.
func (a *testAPI) buy(e saleEvent, name, email string, quantity int) string {
	a.t.Helper()
	body := order(email, e.types["Standing"], quantity)
	body["name"] = name
	a.server.OrderLimit.Limit = 1000 // all of them come from one network address here
	return a.expect("POST", "/public/events/"+e.slug+"/orders", "", body, 201)["token"].(string)
}

func TestOrderChecksFindGroups(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(map[string]any{"name": "Standing", "price_minor": 0, "quantity": 100, "max_per_order": 4, "max_per_buyer": 4})
	path := e.base + "/events/" + e.id + "/order-checks"

	// One mailbox in three spellings, over the limit per buyer; the same address twice is no trick.
	a.buy(e, "Kim Weber", "kim.weber@gmail.com", 4)
	a.buy(e, "K. Weber", "kimweber+a@googlemail.com", 4)
	a.buy(e, "Kim W.", "k.imweber@gmail.com", 1)
	a.buy(e, "Ada Lind", "ada@example.com", 1)
	a.buy(e, "Ada Lind", "ada@example.com", 1)
	// Elsewhere dots make a different mailbox.
	a.buy(e, "Jo Roth", "jo.roth@example.com", 1)
	a.buy(e, "Jo Berg", "joroth@example.com", 1)
	// One name with three mailboxes; two would be chance.
	a.buy(e, "Max Mora", "max1@example.com", 2)
	a.buy(e, " max  MORA", "max2@example.com", 2)
	a.buy(e, "Max Mora", "max3@example.com", 2)
	a.buy(e, "Lea Funk", "lea1@example.com", 1)
	a.buy(e, "Lea Funk", "lea2@example.com", 1)
	// A buyer who keeps none of four tickets, and one who keeps one.
	sendOn := func(token string, n int) {
		for _, ticket := range a.orderTickets(token)[:n] {
			a.expect("POST", "/public/orders/"+token+"/tickets/"+ticket["id"].(string)+"/transfer", "", to("friend@example.com", "Friend", "en"), 200)
		}
	}
	sendOn(a.buy(e, "Pia Holm", "pia@example.com", 4), 4)
	sendOn(a.buy(e, "Uli Sand", "uli@example.com", 4), 3)

	checks := a.list(path, e.owner)
	got := map[any]map[string]any{}
	for _, c := range checks {
		got[c["signal"]] = c
	}
	if len(checks) != 3 || len(got) != 3 {
		t.Fatalf("checks = %v", checks)
	}
	if checks[0]["signal"] != "same_mailbox" {
		t.Errorf("the one with most tickets isn't first: %v", checks[0])
	}
	mailbox := got["same_mailbox"]
	if mailbox["order_count"] != 3.0 || mailbox["tickets"] != 9.0 || mailbox["addresses"] != 3.0 || mailbox["sent_on"] != 0.0 {
		t.Errorf("same mailbox = %v", mailbox)
	}
	if over := mailbox["over_limit"].([]any); len(over) != 1 || over[0].(map[string]any)["tickets"] != 9.0 || over[0].(map[string]any)["max_per_buyer"] != 4.0 {
		t.Errorf("over the limit = %v", over)
	}
	if orders := mailbox["orders"].([]any); len(orders) != 3 || orders[0].(map[string]any)["email"] != "kim.weber@gmail.com" {
		t.Errorf("orders = %v", orders)
	}
	if name := got["same_name"]; name["order_count"] != 3.0 || name["tickets"] != 6.0 || name["addresses"] != 3.0 {
		t.Errorf("same name = %v", name)
	}
	if sent := got["all_sent_on"]; sent["order_count"] != 1.0 || sent["sent_on"] != 4.0 || len(sent["over_limit"].([]any)) != 0 {
		t.Errorf("all sent on = %v", sent)
	}

	// Another event's orders aren't in it, and it's for owners and managers.
	door := a.signUpVerified("door@example.com", "door password")
	a.join(e.owner, strings.TrimPrefix(e.base, "/organisations/"), "door@example.com", door, "door_staff")
	a.expect("GET", path, "", nil, 401)
	a.expect("GET", path, door, nil, 403)
	stranger := a.signUpVerified("lee@example.com", "stranger password")
	a.expect("GET", path, stranger, nil, 404)
}

func TestExplainOrderCheck(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(map[string]any{"name": "Standing", "price_minor": 0, "quantity": 100, "max_per_order": 4, "max_per_buyer": 4})
	a.buy(e, "Kim Weber", "kim@example.com", 4)
	a.buy(e, "Kim Weber", "kim+2@example.com", 3)
	path := e.base + "/events/" + e.id + "/order-checks"
	explain := path + "/" + a.list(path, e.owner)[0]["id"].(string) + "/explanation"
	german := map[string]any{"language": "de"}

	if body := a.expect("POST", explain, e.owner, german, 503); errorCode(body) != "ai_off" {
		t.Fatalf("body = %v", body)
	}
	model := &fakeModel{answer: `{"stands_out":" 7 Tickets. ","harmless":"Familie.","check":"Nachfragen."}`}
	a.server.AI = model
	got := a.expect("POST", explain, e.owner, german, 200)
	if got["stands_out"] != "7 Tickets." || got["harmless"] != "Familie." || got["check"] != "Nachfragen." {
		t.Fatalf("explanation = %v", got)
	}
	asked := model.asked[0]
	if !strings.Contains(asked.System, "in German") || !strings.Contains(asked.User, `"tickets":7`) || !strings.Contains(asked.User, `"max_per_buyer":4`) {
		t.Fatalf("asked %+v", asked)
	}
	// Who the buyers are stays here.
	if all := strings.ToLower(asked.System + asked.User); strings.Contains(all, "kim") || strings.Contains(all, "example.com") {
		t.Fatalf("a buyer is in %s", asked.User)
	}

	a.expect("POST", path+"/same_name-0/explanation", e.owner, german, 404)
	a.expect("POST", explain, e.owner, map[string]any{"language": "fr"}, 422)
	model.answer = `{"stands_out":"7","harmless":" ","check":"x"}`
	if body := a.expect("POST", explain, e.owner, german, 503); errorCode(body) != "ai_unavailable" {
		t.Fatalf("body = %v", body)
	}
	model.err = ai.ErrRefused
	if body := a.expect("POST", explain, e.owner, german, 422); field(body, "explanation") != "refused" {
		t.Fatalf("body = %v", body)
	}
	a.expect("POST", explain, e.owner, german, 429) // the 4th in the hour

	// Refunded orders are out of it.
	if _, err := a.pool.Exec(context.Background(), "UPDATE orders SET status = 'refunded'"); err != nil {
		t.Fatal(err)
	}
	if left := a.list(path, e.owner); len(left) != 0 {
		t.Fatalf("checks = %v", left)
	}
}
