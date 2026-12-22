package httpapi

import (
	"context"
	"errors"
	"fmt"
	"math"
	"math/rand/v2"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/abdullahrather/doorline/server/internal/auth"
	"github.com/abdullahrather/doorline/server/internal/db"
)

// Demo is how to look at the demo data.
type Demo struct {
	// Owner, Manager and Door are the email addresses of the accounts.
	Owner, Manager, Door string
	// OrderToken opens the owner's own order for the seated event.
	OrderToken string
}

const demoOwner = "alex@doorline.example"

var (
	// ErrDemoExists says that the database has the demo data already.
	ErrDemoExists = errors.New("the demo data is there already")
	// ErrDemoPassword says that the password isn't one an account may have.
	ErrDemoPassword = errors.New("the demo needs a password of 10 to 128 characters")
)

// CreateDemo fills the database with a made-up organiser: a team, two venues, one of them seated,
// and events before, during and after their sales, with orders and check-ins. No money moved for
// these orders and nobody gets an email. It is all or nothing, and the same every time but for the
// secrets. The accounts share password, which has to be as good as one for signing up.
func (s *Server) CreateDemo(ctx context.Context, password string) (Demo, error) {
	fields := map[string]string{}
	if checkPassword(password, fields); len(fields) > 0 {
		return Demo{}, ErrDemoPassword
	}
	zone, err := time.LoadLocation("Europe/Berlin")
	if err != nil {
		return Demo{}, err
	}
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return Demo{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	d := &demo{Server: s, q: db.New(tx), now: time.Now().Truncate(time.Second), random: rand.New(rand.NewPCG(11, 2026))}
	d.today = d.now.In(zone)
	out, err := d.fill(ctx, password)
	if err != nil {
		return Demo{}, err
	}
	return out, tx.Commit(ctx)
}

type demo struct {
	*Server
	q          *db.Queries
	now, today time.Time
	random     *rand.Rand
	org, door  uuid.UUID
}

// demoType is a ticket type and how many of its tickets are sold.
type demoType struct {
	name, description string
	price             int64
	quantity, sold    int32
	sections          []uuid.UUID
	id                uuid.UUID
}

type demoEvent struct {
	name, description string
	venue             uuid.UUID
	starts            time.Time
	length            time.Duration
	// onSale is how long before now, or before the start if that was earlier, sales opened.
	onSale time.Duration
	draft  bool
	types  []*demoType

	db.Event
	seats map[uuid.UUID][]db.Seat // free, by section
	names []int
}

func (d *demo) fill(ctx context.Context, password string) (Demo, error) {
	out := Demo{Owner: demoOwner, Manager: "robin@doorline.example", Door: "sam@doorline.example"}
	hash, err := auth.HashPassword(password)
	if err != nil {
		return Demo{}, err
	}
	org, err := d.q.CreateOrganisation(ctx, "Northlight Events")
	if err != nil {
		return Demo{}, err
	}
	d.org = org.ID
	for _, member := range []struct{ email, name, role string }{
		{out.Owner, "Alex Winter", "owner"}, {out.Manager, "Robin Sommer", "manager"}, {out.Door, "Sam Holm", "door_staff"},
	} {
		user, err := d.q.CreateUser(ctx, db.CreateUserParams{Email: member.email, Name: member.name, PasswordHash: hash, Locale: "en"})
		if isNoRows(err) {
			return Demo{}, ErrDemoExists
		}
		if err != nil {
			return Demo{}, err
		}
		if err := errors.Join(d.q.MarkEmailVerified(ctx, user.ID),
			d.q.AddMember(ctx, db.AddMemberParams{OrganisationID: org.ID, UserID: user.ID, Role: member.role})); err != nil {
			return Demo{}, err
		}
		d.door = user.ID
	}

	hall, err := d.q.CreateVenue(ctx, db.CreateVenueParams{OrganisationID: org.ID, Name: "Kranhalle", Address: "Am Speicher 12", City: "Hamburg", Country: "DE"})
	if err != nil {
		return Demo{}, err
	}
	theatre, err := d.q.CreateVenue(ctx, db.CreateVenueParams{OrganisationID: org.ID, Name: "Lindentheater", Address: "Lindenallee 3", City: "Hamburg", Country: "DE"})
	if err != nil {
		return Demo{}, err
	}
	stalls, err := d.section(ctx, theatre.ID, "Stalls", 'A', 12, 24, 0, 0)
	if err != nil {
		return Demo{}, err
	}
	circle, err := d.section(ctx, theatre.ID, "Circle", 'N', 5, 28, -20, 230)
	if err != nil {
		return Demo{}, err
	}

	past := &demoEvent{name: "Autumn Comedy Night", venue: hall.ID, starts: d.day(-24, 20), length: 3 * time.Hour, onSale: 30 * 24 * time.Hour,
		description: "Five comedians, one microphone and no second takes. Doors open an hour before the show.",
		types:       []*demoType{{name: "Standing", price: 1800, quantity: 260, sold: 247}}}
	fair := &demoEvent{name: "Makers' Fair", venue: hall.ID, starts: d.now.Truncate(15 * time.Minute).Add(-2 * time.Hour), length: 7 * time.Hour, onSale: 21 * 24 * time.Hour,
		description: "Sixty workshops show and sell what they make: ceramics, prints, knives, instruments. Bring something broken to the repair table.",
		types: []*demoType{
			{name: "Day ticket", price: 900, quantity: 450, sold: 318},
			{name: "Workshop pass", description: "Includes one workshop of your choice.", price: 2900, quantity: 80, sold: 74},
		}}
	festival := &demoEvent{name: "Harbour Lights Festival", venue: hall.ID, starts: d.day(23, 16), length: 8 * time.Hour, onSale: 28 * 24 * time.Hour,
		description: "Eight bands on two stages by the water, light installations after dark, and food from the harbour's kitchens. The last act ends at midnight.",
		types: []*demoType{
			{name: "Early bird", price: 3500, quantity: 150, sold: 150},
			{name: "Festival ticket", price: 4900, quantity: 500, sold: 291},
			{name: "Backstage", description: "Its own entrance, a seat with a view and a drink on arrival.", price: 11900, quantity: 40, sold: 27},
		}}
	quartet := &demoEvent{name: "An Evening of Strings", venue: theatre.ID, starts: d.day(12, 19), length: 150 * time.Minute, onSale: 18 * 24 * time.Hour,
		description: "The Lindenquartett plays two centuries of chamber music, with an interval. Latecomers are let in between the pieces.",
		types: []*demoType{
			{name: "Stalls", price: 4200, quantity: 288, sold: 171, sections: []uuid.UUID{stalls}},
			{name: "Circle", price: 2800, quantity: 140, sold: 58, sections: []uuid.UUID{circle}},
		}}
	rehearsal := &demoEvent{name: "Open Rehearsal", venue: theatre.ID, starts: d.day(9, 11), length: 2 * time.Hour, onSale: 6 * 24 * time.Hour,
		description: "Sit in while the quartet works through its programme. Free, but bring a ticket: there are only so many chairs.",
		types:       []*demoType{{name: "Free ticket", quantity: 120, sold: 43}}}
	draft := &demoEvent{name: "Spring Opening", venue: hall.ID, starts: d.day(80, 18), length: 5 * time.Hour, draft: true,
		description: "The hall opens for the new season. The line-up is still to come.",
		types:       []*demoType{{name: "Standard", price: 2200, quantity: 400}}}
	for _, e := range []*demoEvent{past, fair, festival, quartet, rehearsal, draft} {
		if err := d.create(ctx, e); err != nil {
			return Demo{}, fmt.Errorf("%s: %w", e.name, err)
		}
	}

	if out.OrderToken, err = d.order(ctx, quartet, quartet.types[0], 2, "Alex Winter", demoOwner, d.now.Add(-50*time.Hour), nil); err != nil {
		return Demo{}, err
	}
	if _, err := d.order(ctx, festival, festival.types[1], 2, "Alex Winter", demoOwner, d.now.Add(-26*time.Hour), nil); err != nil {
		return Demo{}, err
	}
	// Orders worth a look: one mailbox under three addresses.
	for i, label := range []string{"", "+two", "+more"} {
		if _, err := d.order(ctx, festival, festival.types[1], 4, "Kim Falk", "kim.falk"+label+"@mail.example", d.now.Add(time.Duration(i*9-300)*time.Minute), nil); err != nil {
			return Demo{}, err
		}
	}
	for _, e := range []*demoEvent{past, fair} {
		if err := d.admit(ctx, e); err != nil {
			return Demo{}, err
		}
	}
	return out, nil
}

// day is hour o'clock in Hamburg, days from today.
func (d *demo) day(days, hour int) time.Time {
	return time.Date(d.today.Year(), d.today.Month(), d.today.Day()+days, hour, 0, 0, 0, d.today.Location())
}

// section draws rows of seats that bend round towards the stage, with wheelchair spaces and
// companion seats at the ends of the last row.
func (d *demo) section(ctx context.Context, venue uuid.UUID, name string, firstRow rune, rows, perRow int, x, y float64) (uuid.UUID, error) {
	section, err := d.q.CreateSection(ctx, db.CreateSectionParams{VenueID: venue, Name: name})
	if err != nil {
		return uuid.Nil, err
	}
	const margin, bend = 20, 40
	var seats []SeatInput
	for r := range rows {
		for n := range perRow {
			kind := Standard
			if edge := min(n, perRow-1-n); r == rows-1 && edge < 4 {
				kind = []SeatKind{Wheelchair, Companion}[edge%2]
			}
			across := float64(n)/float64(perRow-1)*2 - 1
			seats = append(seats, SeatInput{
				Row: string(firstRow + rune(r)), Number: fmt.Sprint(n + 1), Kind: &kind,
				X: margin + x + float64(n*10), Y: math.Round((margin+y+bend*(1-across*across)+float64(r*12))*10) / 10,
			})
		}
	}
	_, err = saveSeats(ctx, d.q, section, seats)
	return section.ID, err
}

// create makes an event with its ticket types and the orders for the tickets sold.
func (d *demo) create(ctx context.Context, e *demoEvent) error {
	id, err := uuid.NewV7()
	if err != nil {
		return err
	}
	const tax = 70_000 // 7 %
	if e.Event, err = d.q.CreateEvent(ctx, db.CreateEventParams{
		ID: id, TicketKeySeed: d.TicketKeys.NewSeed(id), OrganisationID: d.org, VenueID: e.venue, Slug: newSlug(e.name), Name: e.name, Description: e.description,
		StartsAt: e.starts, EndsAt: e.starts.Add(e.length), TimeZone: "Europe/Berlin", Currency: "EUR", TaxRatePpm: tax,
	}); err != nil {
		return err
	}
	e.seats = map[uuid.UUID][]db.Seat{}
	for _, t := range e.types {
		row, err := d.q.CreateTicketType(ctx, db.CreateTicketTypeParams{EventID: id, Name: t.name, Description: t.description, PriceMinor: t.price, Quantity: t.quantity, MaxPerOrder: 6})
		if err != nil {
			return err
		}
		t.id = row.ID
		if len(t.sections) == 0 {
			continue
		}
		if err := d.q.SetTicketTypeSections(ctx, db.SetTicketTypeSectionsParams{TicketTypeID: t.id, SectionIds: t.sections}); err != nil {
			return err
		}
		for _, section := range t.sections {
			if e.seats[t.id], err = d.q.ListSectionSeats(ctx, section); err != nil {
				return err
			}
		}
	}
	if e.draft {
		return nil
	}
	if _, err := d.q.PublishEvent(ctx, db.PublishEventParams{OrganisationID: d.org, ID: id}); err != nil {
		return err
	}
	if err := d.q.DemoEventReminded(ctx, id); err != nil {
		return err
	}
	ten := int32(10)
	promo, err := d.q.CreatePromoCode(ctx, db.CreatePromoCodeParams{EventID: id, Code: "NORTHLIGHT10", PercentOff: &ten})
	if err != nil {
		return err
	}
	return d.sell(ctx, e, promo)
}

// sell makes the orders for an event's sold tickets, oldest first: a rush when sales open, then
// a steady trickle.
func (d *demo) sell(ctx context.Context, e *demoEvent, promo db.PromoCode) error {
	type sale struct {
		at       time.Time
		t        *demoType
		quantity int
	}
	until := d.now
	if e.starts.Before(until) {
		until = e.starts
	}
	opened := until.Add(-e.onSale)
	var sales []sale
	for _, t := range e.types {
		for left := int(t.sold); left > 0; {
			quantity := min(left, []int{1, 2, 2, 2, 3, 4}[d.random.IntN(6)])
			left -= quantity
			share := d.random.Float64()
			if d.random.IntN(3) == 0 || t.sold == t.quantity {
				share *= share * 0.3
			}
			sales = append(sales, sale{opened.Add(time.Duration(share * float64(until.Sub(opened)))).Truncate(time.Second), t, quantity})
		}
	}
	slices.SortFunc(sales, func(a, b sale) int { return a.at.Compare(b.at) })
	e.names = d.random.Perm(len(demoFirstNames) * len(demoLastNames))
	for i, sale := range sales {
		first, last := demoFirstNames[e.names[i]%len(demoFirstNames)], demoLastNames[e.names[i]/len(demoFirstNames)]
		var code *db.PromoCode
		if d.random.IntN(8) == 0 {
			code = &promo
		}
		email := strings.ToLower(first + "." + last + "@mail.example")
		if _, err := d.order(ctx, e, sale.t, sale.quantity, first+" "+last, email, sale.at, code); err != nil {
			return err
		}
	}
	return nil
}

// order makes a confirmed order with its tickets, as if it had been placed at, and returns its token.
func (d *demo) order(ctx context.Context, e *demoEvent, t *demoType, quantity int, name, email string, at time.Time, promo *db.PromoCode) (string, error) {
	token, hash, err := auth.NewToken()
	if err != nil {
		return "", err
	}
	locale := "de"
	if d.random.IntN(3) == 0 {
		locale = "en"
	}
	params := db.CreateOrderParams{
		EventID: e.ID, TokenHash: hash, Email: email, Name: name, Locale: locale, Currency: e.Currency, TotalMinor: t.price * int64(quantity),
		Status: "confirmed", ExpiresAt: at.Add(holdFor), ConfirmedAt: &at, TaxRatePpm: e.TaxRatePpm, TaxIncluded: true,
	}
	if promo != nil && t.price > 0 {
		params.PromoCodeID, params.DiscountMinor = &promo.ID, discountFor(*promo, params.TotalMinor)
		params.TotalMinor -= params.DiscountMinor
	}
	params.TaxMinor = taxOn(params.TotalMinor, e.TaxRatePpm, true)
	order, err := d.q.CreateOrder(ctx, params)
	if err != nil {
		return "", err
	}
	if err := d.q.AddOrderItem(ctx, db.AddOrderItemParams{OrderID: order.ID, TicketTypeID: t.id, Quantity: int32(quantity), PriceMinor: t.price}); err != nil {
		return "", err
	}
	if len(t.sections) > 0 {
		claim := db.ClaimSeatsParams{EventID: e.ID, OrderID: order.ID}
		for _, seat := range d.pickSeats(e, t, quantity) {
			claim.SeatIds, claim.TicketTypeIds = append(claim.SeatIds, seat), append(claim.TicketTypeIds, t.id)
		}
		if err := d.q.ClaimSeats(ctx, claim); err != nil {
			return "", err
		}
	}
	if err := d.q.IssueTickets(ctx, order.ID); err != nil {
		return "", err
	}
	return token, d.q.DemoOrderAt(ctx, db.DemoOrderAtParams{ID: order.ID, At: at})
}

// pickSeats takes free standard seats side by side, mostly near the front, or any when no such
// group is found.
func (d *demo) pickSeats(e *demoEvent, t *demoType, quantity int) []uuid.UUID {
	free := e.seats[t.id]
	start := 0
	for range 200 {
		share := d.random.Float64()
		start = int(share * math.Sqrt(share) * float64(len(free)-quantity))
		group := free[start : start+quantity]
		if group[quantity-1].Position-group[0].Position == int32(quantity-1) && group[0].RowLabel == group[quantity-1].RowLabel &&
			!slices.ContainsFunc(group, func(s db.Seat) bool { return s.Kind != "standard" }) {
			break
		}
	}
	var ids []uuid.UUID
	for _, seat := range free[start : start+quantity] {
		ids = append(ids, seat.ID)
	}
	e.seats[t.id] = slices.Delete(slices.Clone(free), start, start+quantity)
	return ids
}

// admit gives an event two entrances and checks in most of the tickets for it, up to now.
func (d *demo) admit(ctx context.Context, e *demoEvent) error {
	var entrances []uuid.UUID
	for _, name := range []string{"Main entrance", "Quay side"} {
		entrance, err := d.q.CreateEntrance(ctx, db.CreateEntranceParams{EventID: e.ID, Name: name})
		if err != nil {
			return err
		}
		var types []uuid.UUID
		for _, t := range e.types {
			types = append(types, t.id)
		}
		if _, err := d.q.AddEntranceTicketTypes(ctx, db.AddEntranceTicketTypesParams{EntranceID: entrance.ID, EventID: e.ID, TicketTypeIds: types}); err != nil {
			return err
		}
		entrances = append(entrances, entrance.ID)
	}
	tickets, err := d.q.ListDoorTickets(ctx, e.ID)
	if err != nil {
		return err
	}
	opened := e.starts.Add(-45 * time.Minute)
	for _, ticket := range tickets {
		// Most people come around the start.
		at := opened.Add(time.Duration((d.random.Float64() + d.random.Float64()) * float64(75*time.Minute))).Truncate(time.Second)
		if d.random.IntN(12) == 0 || at.After(d.now) {
			continue
		}
		door := min(d.random.IntN(3), 1) // the quay side is the busier one
		if err := d.q.CheckIn(ctx, db.CheckInParams{
			TicketID: ticket.ID, EventID: e.ID, ScanID: uuid.New(), EntranceID: &entrances[door], DeviceID: fmt.Sprintf("demo-phone-%d", door+1), ScannedBy: &d.door, ScannedAt: at,
		}); err != nil {
			return err
		}
	}
	return nil
}

// The buyers' names: any first name goes with any last name.
var (
	demoFirstNames = strings.Fields("Ada Ben Carla David Elif Finn Greta Hassan Ida Jonas Katja Leon Mira Nils Olga Paul Rana Simon Tara Umut Vera Willem Yara Zoe")
	demoLastNames  = strings.Fields("Adler Brandt Conrad Demir Engel Fuchs Graf Hansen Iversen Jansen Kaya Lorenz Moreau Novak Okafor Petrov Quast Richter Silva Thiel Ulrich Vogel Weiss Yilmaz Ziegler")
)
