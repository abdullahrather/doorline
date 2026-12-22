package httpapi

import (
	"context"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/abdullahrather/doorline/server/internal/db"
)

func (a *testAPI) promoCode(e saleEvent, body map[string]any) map[string]any {
	a.t.Helper()
	return a.expect("POST", e.base+"/events/"+e.id+"/promo-codes", e.owner, body, 201)
}

func orderWithCode(email, code string, items ...any) map[string]any {
	o := order(email, items...)
	o["promo_code"] = code
	return o
}

func TestOrganisersMakePromoCodes(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(map[string]any{"name": "Standing", "price_minor": 2500, "quantity": 9, "max_per_order": 4})
	codes := e.base + "/events/" + e.id + "/promo-codes"

	created := a.promoCode(e, map[string]any{"code": " summer-20 ", "percent_off": 20, "max_uses": 50})
	if created["code"] != "SUMMER-20" || created["percent_off"] != float64(20) || created["uses"] != float64(0) || created["max_uses"] != float64(50) || created["ended"] != false {
		t.Fatalf("created = %v", created)
	}
	past := time.Now().Add(-time.Hour)
	for _, c := range []struct {
		body        map[string]any
		field, want string
	}{
		{map[string]any{"code": "Summer-20", "percent_off": 10}, "code", "taken"},
		{map[string]any{"code": "ab", "percent_off": 10}, "code", "invalid"},
		{map[string]any{"code": "TWO WORDS", "percent_off": 10}, "code", "invalid"},
		{map[string]any{"code": "BOTH", "percent_off": 10, "amount_off_minor": 500}, "percent_off", "required"},
		{map[string]any{"code": "NEITHER"}, "percent_off", "required"},
		{map[string]any{"code": "TOO-MUCH", "percent_off": 101}, "percent_off", "out_of_range"},
		{map[string]any{"code": "NOTHING", "amount_off_minor": 0}, "amount_off_minor", "out_of_range"},
		{map[string]any{"code": "NO-USES", "percent_off": 10, "max_uses": 0}, "max_uses", "out_of_range"},
		{map[string]any{"code": "LATE", "percent_off": 10, "ends_at": past}, "ends_at", "in_past"},
	} {
		body := a.expect("POST", codes, e.owner, c.body, 422)
		if got := body["fields"].(map[string]any)[c.field]; got != c.want {
			t.Errorf("%v: %s = %v, want %s", c.body, c.field, got, c.want)
		}
	}

	// Door staff see the codes but can't make or end them.
	door := a.signUpVerified("door@example.com", "door password")
	a.join(e.owner, strings.TrimPrefix(e.base, "/organisations/"), "door@example.com", door, "door_staff")
	if list := a.list(codes, door); len(list) != 1 || list[0]["code"] != "SUMMER-20" {
		t.Fatalf("list = %v", list)
	}
	a.expect("POST", codes, door, map[string]any{"code": "DOOR", "percent_off": 10}, 403)
	a.expect("POST", codes+"/"+created["id"].(string)+"/end", door, nil, 403)
	a.expect("POST", codes+"/"+e.id+"/end", e.owner, nil, 404)
}

func TestPromoCodesAtCheckout(t *testing.T) {
	a := newTestAPI(t)
	a.server.Payments = &fakePayments{}
	e := a.publishedEvent(map[string]any{"name": "Standing", "price_minor": 2500, "quantity": 20, "max_per_order": 4})
	path := "/public/events/" + e.slug + "/orders"
	standing := e.types["Standing"]
	summer := a.promoCode(e, map[string]any{"code": "SUMMER-20", "percent_off": 20})
	a.promoCode(e, map[string]any{"code": "CREW", "amount_off_minor": 10000})
	once := a.promoCode(e, map[string]any{"code": "ONCE", "percent_off": 50, "max_uses": 1})

	// Typed in any case, a percentage comes off the subtotal.
	got := a.expect("POST", path, "", orderWithCode("ada@example.com", " summer-20", standing, 2), 201)["order"].(map[string]any)
	if got["total_minor"] != float64(4000) || got["discount_minor"] != float64(1000) || got["promo_code"] != "SUMMER-20" || got["status"] != "pending" {
		t.Fatalf("order = %v", got)
	}
	// An amount comes off down to zero at most, and an order with nothing to pay is confirmed.
	got = a.expect("POST", path, "", orderWithCode("crew@example.com", "crew", standing, 1), 201)["order"].(map[string]any)
	if got["total_minor"] != float64(0) || got["discount_minor"] != float64(2500) || got["status"] != "confirmed" {
		t.Fatalf("order = %v", got)
	}
	if sent := a.mail.to("crew@example.com"); len(sent) != 1 || !strings.Contains(sent[0].Body, "Rabatt (CREW)  -25,00 EUR") || !strings.Contains(sent[0].Body, "Gesamt: 0,00 EUR") {
		t.Fatalf("sent = %+v", sent)
	}

	// Unknown codes, and codes of other events, are not found; so are ended ones.
	for _, code := range []string{"NOPE", "summer20"} {
		body := a.expect("POST", path, "", orderWithCode("bea@example.com", code, standing, 1), 422)
		if body["fields"].(map[string]any)["promo_code"] != "not_found" {
			t.Fatalf("%s: body = %v", code, body)
		}
	}
	venue := a.expect("POST", e.base+"/venues", e.owner, map[string]any{"name": "Small Hall", "address": "Kai 2", "city": "Hamburg", "country": "DE"}, 201)["id"]
	starts := time.Now().Add(40 * 24 * time.Hour).UTC().Truncate(time.Second)
	other := a.expect("POST", e.base+"/events", e.owner, map[string]any{
		"venue_id": venue, "name": "Autumn Jazz", "starts_at": starts, "ends_at": starts.Add(time.Hour), "time_zone": "Europe/Berlin", "currency": "EUR",
	}, 201)
	seat := a.expect("POST", e.base+"/events/"+other["id"].(string)+"/ticket-types", e.owner, map[string]any{"name": "Seat", "price_minor": 1000, "quantity": 5, "max_per_order": 2}, 201)["id"]
	a.expect("POST", e.base+"/events/"+other["id"].(string)+"/publish", e.owner, nil, 200)
	a.expect("POST", "/public/events/"+other["slug"].(string)+"/orders", "", orderWithCode("bea@example.com", "SUMMER-20", seat, 1), 422)
	codes := e.base + "/events/" + e.id + "/promo-codes"
	if ended := a.expect("POST", codes+"/"+summer["id"].(string)+"/end", e.owner, nil, 200); ended["ends_at"] == nil || ended["ended"] != true || ended["uses"] != float64(1) {
		t.Fatalf("ended = %v", ended)
	}
	a.expect("POST", path, "", orderWithCode("bea@example.com", "SUMMER-20", standing, 1), 422)
	// The order made before keeps its discount.
	if list := a.orderList(e.base+"/events/"+e.id+"/orders", e.owner); len(list) != 1 || list[0]["promo_code"] != "CREW" || list[0]["discount_minor"] != float64(2500) {
		t.Fatalf("orders = %v", list)
	}

	// A code with one use: a running hold uses it, and an expired one gives it back.
	first := a.expect("POST", path, "", orderWithCode("cem@example.com", "ONCE", standing, 1), 201)["order"].(map[string]any)["id"]
	if body := a.expect("POST", path, "", orderWithCode("dan@example.com", "ONCE", standing, 1), 422); body["fields"].(map[string]any)["promo_code"] != "used_up" {
		t.Fatalf("body = %v", body)
	}
	a.expire(first)
	a.expect("POST", path, "", orderWithCode("dan@example.com", "ONCE", standing, 1), 201)
	for _, c := range a.list(codes, e.owner) {
		if c["id"] == once["id"] && c["uses"] != float64(1) {
			t.Fatalf("uses = %v", c)
		}
	}
}

func TestTheLastUseOfACodeGoesOnce(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(map[string]any{"name": "Standing", "price_minor": 2500, "quantity": 20, "max_per_order": 4})
	a.promoCode(e, map[string]any{"code": "ONCE", "percent_off": 50, "max_uses": 1})

	// Hold the ticket types, as an order in progress does, so both orders wait and then go one by one.
	ctx := t.Context()
	tx, err := a.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, "SELECT 1 FROM ticket_types WHERE id = $1 FOR UPDATE", e.types["Standing"]); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	statuses := make([]int, 2)
	for i, email := range []string{"ada@example.com", "bea@example.com"} {
		wg.Go(func() {
			statuses[i], _ = a.send("POST", "/public/events/"+e.slug+"/orders", "", orderWithCode(email, "ONCE", e.types["Standing"], 1))
		})
	}
	time.Sleep(300 * time.Millisecond)
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	wg.Wait()
	if statuses[0]+statuses[1] != 201+422 {
		t.Fatalf("statuses = %v, want one 201 and one 422", statuses)
	}
	var uses int
	if err := a.pool.QueryRow(context.Background(), "SELECT count(*) FROM orders WHERE promo_code_id IS NOT NULL").Scan(&uses); err != nil || uses != 1 {
		t.Fatalf("uses = %d, %v", uses, err)
	}
}

func TestDiscounts(t *testing.T) {
	percent, amount := int32(15), int64(700)
	for _, c := range []struct {
		percent  *int32
		amount   *int64
		subtotal int64
		want     int64
	}{
		{&percent, nil, 2500, 375},
		{&percent, nil, 999, 149},
		{nil, &amount, 2500, 700},
		{nil, &amount, 500, 500},
	} {
		code := promoCodeWith(c.percent, c.amount)
		if got := discountFor(code, c.subtotal); got != c.want {
			t.Errorf("discountFor(%v, %v, %d) = %d, want %d", c.percent, c.amount, c.subtotal, got, c.want)
		}
	}
}

func promoCodeWith(percent *int32, amount *int64) db.PromoCode {
	return db.PromoCode{PercentOff: percent, AmountOffMinor: amount}
}
