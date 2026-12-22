package httpapi

import (
	"errors"
	"testing"
)

func TestDemoData(t *testing.T) {
	a := newTestAPI(t)
	const password = "a password for the demo"
	if _, err := a.server.CreateDemo(t.Context(), "short"); !errors.Is(err, ErrDemoPassword) {
		t.Errorf("a short password: got %v, want ErrDemoPassword", err)
	}
	demo, err := a.server.CreateDemo(t.Context(), password)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := a.server.CreateDemo(t.Context(), password); !errors.Is(err, ErrDemoExists) {
		t.Errorf("a second time: got %v, want ErrDemoExists", err)
	}
	for _, email := range []string{demo.Owner, demo.Manager, demo.Door} {
		a.expect("POST", "/auth/login", "", map[string]any{"email": email, "password": password}, 200)
	}
	order := a.expect("GET", "/public/orders/"+demo.OrderToken, "", nil, 200)
	if n := len(order["tickets"].([]any)); n != 2 {
		t.Errorf("the owner's order has %d tickets, want 2", n)
	}

	// What the server would never have let happen.
	for what, query := range map[string]string{
		"ticket types oversold": `SELECT count(*) FROM ticket_types t WHERE quantity < (SELECT count(*) FROM tickets WHERE ticket_type_id = t.id AND status = 'valid')`,
		"tickets of seated types without a seat of their section": `SELECT count(*) FROM tickets JOIN ticket_type_sections s USING (ticket_type_id)
			LEFT JOIN seats ON seats.id = tickets.seat_id AND seats.section_id = s.section_id WHERE seats.id IS NULL`,
		"orders whose items don't add up": `SELECT count(*) FROM orders WHERE total_minor + discount_minor <> (SELECT sum(quantity * price_minor) FROM order_items WHERE order_id = orders.id)`,
		"orders or check-ins to come":     `SELECT (SELECT count(*) FROM orders WHERE created_at > now()) + (SELECT count(*) FROM check_ins WHERE scanned_at > now())`,
		"events due a reminder":           `SELECT count(*) FROM events WHERE published_at IS NOT NULL AND reminder_sent_at IS NULL`,
	} {
		var n int
		if err := a.pool.QueryRow(t.Context(), query).Scan(&n); err != nil {
			t.Fatal(what, err)
		}
		if n != 0 {
			t.Errorf("%d %s", n, what)
		}
	}
	// What the screens need something to show of.
	for what, query := range map[string]string{
		"check-ins":              `SELECT count(*) FROM check_ins`,
		"a sold-out ticket type": `SELECT count(*) FROM ticket_types t WHERE quantity = (SELECT count(*) FROM tickets WHERE ticket_type_id = t.id)`,
		"discounted orders":      `SELECT count(*) FROM orders WHERE discount_minor > 0`,
		"seats taken":            `SELECT count(*) FROM seat_claims`,
	} {
		var n int
		if err := a.pool.QueryRow(t.Context(), query).Scan(&n); err != nil {
			t.Fatal(what, err)
		}
		if n == 0 {
			t.Errorf("the demo has no %s", what)
		}
	}
	if len(a.mail.sent) != 0 {
		t.Errorf("%d emails sent, want none", len(a.mail.sent))
	}
}
