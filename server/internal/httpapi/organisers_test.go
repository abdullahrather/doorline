package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/abdullahrather/doorline/server/internal/db"
)

// createOrganisation makes an organisation owned by token's person and returns its ID.
func (a *testAPI) createOrganisation(token, name string) string {
	a.t.Helper()
	return a.expect("POST", "/organisations", token, map[string]any{"name": name}, 201)["id"].(string)
}

// join invites email to the organisation with role and accepts as token's person.
func (a *testAPI) join(ownerToken, organisationID, email, token, role string) {
	a.t.Helper()
	a.expect("POST", "/organisations/"+organisationID+"/invitations", ownerToken, map[string]any{"email": email, "role": role}, 202)
	a.expect("POST", "/invitations/accept", token, map[string]any{"token": a.mail.linkToken(a.t, email)}, 200)
}

// list expects a 200 with a JSON array.
func (a *testAPI) list(path, token string) []map[string]any {
	a.t.Helper()
	status, raw := a.send("GET", path, token, nil)
	var items []map[string]any
	if err := json.Unmarshal(raw, &items); status != 200 || err != nil {
		a.t.Fatalf("GET %s: status %d, %s", path, status, raw)
	}
	return items
}

func errorCode(body map[string]any) any { return body["code"] }

func field(body map[string]any, name string) any {
	fields, _ := body["fields"].(map[string]any)
	return fields[name]
}

func TestInvitationsAndRoles(t *testing.T) {
	a := newTestAPI(t)
	owner := a.signUpVerified("owner@example.com", "owner password")
	org := a.createOrganisation(owner, " Night Owl Concerts ")

	if orgs := a.list("/organisations", owner); len(orgs) != 1 || orgs[0]["id"] != org {
		t.Fatalf("organisations = %v", orgs)
	}
	got := a.expect("GET", "/organisations/"+org, owner, nil, 200)
	if got["name"] != "Night Owl Concerts" || got["role"] != "owner" {
		t.Fatalf("organisation = %v", got)
	}

	// The invited person has no account yet: the email is in the inviter's language.
	a.expect("POST", "/organisations/"+org+"/invitations", owner, map[string]any{"email": " Kai@Example.com", "role": "manager"}, 202)
	sent := a.mail.to("kai@example.com")
	if len(sent) != 1 || sent[0].Subject != "Join Night Owl Concerts on Doorline" || !strings.Contains(sent[0].Body, "http://web.test/en/invitation?token=") {
		t.Fatalf("invitation email = %+v", sent)
	}
	firstLink := a.mail.linkToken(t, "kai@example.com")
	// Inviting again replaces the link.
	a.expect("POST", "/organisations/"+org+"/invitations", owner, map[string]any{"email": "kai@example.com", "role": "manager"}, 202)
	link := a.mail.linkToken(t, "kai@example.com")
	members := a.expect("GET", "/organisations/"+org+"/members", owner, nil, 200)
	if invitations := members["invitations"].([]any); len(invitations) != 1 || invitations[0].(map[string]any)["email"] != "kai@example.com" {
		t.Fatalf("invitations = %v", members["invitations"])
	}

	// Someone else can't use it, and trying doesn't use it up.
	other := a.signUpVerified("other@example.com", "other password")
	if body := a.expect("POST", "/invitations/accept", other, map[string]any{"token": link}, 403); errorCode(body) != "wrong_account" {
		t.Fatalf("body = %v", body)
	}
	kai := a.signUpVerified("kai@example.com", "kai password")
	a.expect("POST", "/invitations/accept", kai, map[string]any{"token": firstLink}, 400)
	joined := a.expect("POST", "/invitations/accept", kai, map[string]any{"token": link}, 200)
	if joined["id"] != org || joined["role"] != "manager" {
		t.Fatalf("joined = %v", joined)
	}
	a.expect("POST", "/invitations/accept", kai, map[string]any{"token": link}, 400)

	members = a.expect("GET", "/organisations/"+org+"/members", kai, nil, 200)
	if len(members["members"].([]any)) != 2 || len(members["invitations"].([]any)) != 0 {
		t.Fatalf("members = %v", members)
	}
	if body := a.expect("POST", "/organisations/"+org+"/invitations", owner, map[string]any{"email": "kai@example.com", "role": "owner"}, 409); errorCode(body) != "already_member" {
		t.Fatalf("body = %v", body)
	}

	// Managers don't manage people or the organisation.
	a.expect("PUT", "/organisations/"+org, kai, map[string]any{"name": "Renamed"}, 403)
	a.expect("POST", "/organisations/"+org+"/invitations", kai, map[string]any{"email": "new@example.com", "role": "manager"}, 403)
	ownerID := a.expect("GET", "/me", owner, nil, 200)["id"].(string)
	kaiID := a.expect("GET", "/me", kai, nil, 200)["id"].(string)
	a.expect("PUT", "/organisations/"+org+"/members/"+ownerID, kai, map[string]any{"role": "door_staff"}, 403)
	a.expect("DELETE", "/organisations/"+org+"/members/"+ownerID, kai, nil, 403)

	// Outsiders don't learn that the organisation exists.
	if body := a.expect("GET", "/organisations/"+org, other, nil, 404); errorCode(body) != "not_found" {
		t.Fatalf("body = %v", body)
	}
	a.expect("GET", "/organisations/"+org+"/members", other, nil, 404)
	a.expect("GET", "/organisations/"+uuid.NewString(), owner, nil, 404)

	// The last owner stays.
	if body := a.expect("PUT", "/organisations/"+org+"/members/"+ownerID, owner, map[string]any{"role": "manager"}, 409); errorCode(body) != "last_owner" {
		t.Fatalf("body = %v", body)
	}
	a.expect("DELETE", "/organisations/"+org+"/members/"+ownerID, owner, nil, 409)
	a.expect("PUT", "/organisations/"+org+"/members/"+kaiID, owner, map[string]any{"role": "chief"}, 422)
	a.expect("PUT", "/organisations/"+org+"/members/"+uuid.NewString(), owner, map[string]any{"role": "manager"}, 404)

	// With a second owner, the first can step down.
	a.expect("PUT", "/organisations/"+org+"/members/"+kaiID, owner, map[string]any{"role": "owner"}, 204)
	a.expect("PUT", "/organisations/"+org+"/members/"+ownerID, owner, map[string]any{"role": "door_staff"}, 204)
	a.expect("PUT", "/organisations/"+org, kai, map[string]any{"name": "Night Owl Live"}, 200)

	// Anyone can leave; owners remove others.
	a.expect("DELETE", "/organisations/"+org+"/members/"+ownerID, owner, nil, 204)
	a.expect("GET", "/organisations/"+org, owner, nil, 404)
	if orgs := a.list("/organisations", owner); len(orgs) != 0 {
		t.Fatalf("organisations after leaving = %v", orgs)
	}
	if orgs := a.list("/organisations", kai); len(orgs) != 1 || orgs[0]["name"] != "Night Owl Live" || orgs[0]["role"] != "owner" {
		t.Fatalf("organisations = %v", orgs)
	}
}

func TestInvitationEmailUsesTheInvitedPersonsLanguage(t *testing.T) {
	a := newTestAPI(t)
	owner := a.signUpVerified("owner@example.com", "owner password")
	a.expect("POST", "/auth/signup", "", map[string]any{"email": "lena@example.com", "password": "lena password", "name": "Lena", "locale": "de"}, 202)
	org := a.createOrganisation(owner, "Club Nord")
	a.expect("POST", "/organisations/"+org+"/invitations", owner, map[string]any{"email": "lena@example.com", "role": "door_staff"}, 202)
	sent := a.mail.to("lena@example.com")
	last := sent[len(sent)-1]
	if last.Subject != "Einladung zu Club Nord auf Doorline" || !strings.Contains(last.Body, "http://web.test/de/invitation?token=") {
		t.Fatalf("email = %+v", last)
	}
}

func TestOrganisationNamesAreOneLine(t *testing.T) {
	a := newTestAPI(t)
	owner := a.signUpVerified("owner@example.com", "owner password")
	body := a.expect("POST", "/organisations", owner, map[string]any{"name": "Club\nBcc: x@example.com"}, 422)
	if field(body, "name") != "invalid" {
		t.Fatalf("body = %v", body)
	}
	a.expect("POST", "/organisations", owner, map[string]any{"name": "  "}, 422)
	a.expect("POST", "/organisations", "", map[string]any{"name": "Club"}, 401)
}

func TestTwoOwnersCantBothLeave(t *testing.T) {
	a := newTestAPI(t)
	first := a.signUpVerified("first@example.com", "first password")
	second := a.signUpVerified("second@example.com", "second password")
	org := a.createOrganisation(first, "Two Owners")
	a.join(first, org, "second@example.com", second, "owner")
	ids := []string{a.expect("GET", "/me", first, nil, 200)["id"].(string), a.expect("GET", "/me", second, nil, 200)["id"].(string)}

	// Hold the memberships, so both requests are under way at once before either can finish.
	ctx := t.Context()
	tx, err := a.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, "SELECT 1 FROM memberships WHERE organisation_id = $1 FOR UPDATE", org); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	statuses := make([]int, 2)
	for i, token := range []string{first, second} {
		wg.Go(func() {
			statuses[i], _ = a.call("DELETE", "/organisations/"+org+"/members/"+ids[i], token, nil)
		})
	}
	time.Sleep(300 * time.Millisecond)
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	wg.Wait()
	if statuses[0]+statuses[1] != 204+409 || statuses[0] != 204 && statuses[0] != 409 {
		t.Fatalf("statuses = %v, want one 204 and one 409", statuses)
	}
}

var slugPattern = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)

func TestEventsFromDraftToPublicPage(t *testing.T) {
	a := newTestAPI(t)
	owner := a.signUpVerified("owner@example.com", "owner password")
	org := a.createOrganisation(owner, "Night Owl Concerts")
	base := "/organisations/" + org

	body := a.expect("POST", base+"/venues", owner, map[string]any{"name": "Harbour Hall", "address": "Kai 1", "city": "Hamburg", "country": "de"}, 422)
	if field(body, "country") != "invalid" {
		t.Fatalf("body = %v", body)
	}
	venue := a.expect("POST", base+"/venues", owner, map[string]any{"name": " Harbour Hall ", "address": "Kai 1", "city": "Hamburg", "country": "DE"}, 201)
	venueID := venue["id"].(string)
	a.expect("PUT", base+"/venues/"+venueID, owner, map[string]any{"name": "Harbour Hall", "address": "Kai 2", "city": "Hamburg", "country": "DE"}, 200)

	// A venue of another organisation can't be used.
	otherOwner := a.signUpVerified("rival@example.com", "rival password")
	otherOrg := a.createOrganisation(otherOwner, "Rival")
	otherVenue := a.expect("POST", "/organisations/"+otherOrg+"/venues", otherOwner, map[string]any{"name": "Elsewhere", "address": "Road 1", "city": "Lyon", "country": "FR"}, 201)["id"].(string)

	starts := time.Now().Add(30 * 24 * time.Hour).UTC().Truncate(time.Second)
	event := map[string]any{
		"venue_id": otherVenue, "name": "Summer Jazz", "starts_at": starts, "ends_at": starts.Add(-time.Hour),
		"time_zone": "Mars/Olympus", "currency": "EURO",
	}
	body = a.expect("POST", base+"/events", owner, event, 422)
	for name, reason := range map[string]string{"venue_id": "not_found", "ends_at": "before_start", "time_zone": "invalid", "currency": "invalid"} {
		if field(body, name) != reason {
			t.Errorf("%s = %v, want %s", name, field(body, name), reason)
		}
	}
	event["ends_at"] = starts.Add(40 * 24 * time.Hour)
	if body = a.expect("POST", base+"/events", owner, event, 422); field(body, "ends_at") != "too_long" {
		t.Fatalf("body = %v", body)
	}

	event = map[string]any{
		"venue_id": venueID, "name": "Sommernacht: Jazz & Café", "description": "Three bands on the water.",
		"starts_at": starts, "ends_at": starts.Add(4 * time.Hour), "time_zone": "Europe/Berlin", "currency": "EUR",
	}
	created := a.expect("POST", base+"/events", owner, event, 201)
	eventID, slug := created["id"].(string), created["slug"].(string)
	if created["status"] != "draft" || !strings.HasPrefix(slug, "sommernacht-jazz-cafe-") || !slugPattern.MatchString(slug) {
		t.Fatalf("created = %v", created)
	}
	a.expect("GET", "/public/events/"+slug, "", nil, 404)

	// Publishing needs a ticket type.
	if body = a.expect("POST", base+"/events/"+eventID+"/publish", owner, nil, 422); field(body, "ticket_types") != "required" {
		t.Fatalf("body = %v", body)
	}
	ticket := map[string]any{"name": "Standing", "price_minor": 2500, "quantity": 400, "max_per_order": 6, "sales_end": starts.Add(5 * time.Hour)}
	if body = a.expect("POST", base+"/events/"+eventID+"/ticket-types", owner, ticket, 422); field(body, "sales_end") != "after_event" {
		t.Fatalf("body = %v", body)
	}
	ticket["sales_end"] = starts
	ticket["sales_start"] = starts.Add(time.Minute)
	if body = a.expect("POST", base+"/events/"+eventID+"/ticket-types", owner, ticket, 422); field(body, "sales_end") != "before_start" {
		t.Fatalf("body = %v", body)
	}
	delete(ticket, "sales_start")
	standing := a.expect("POST", base+"/events/"+eventID+"/ticket-types", owner, ticket, 201)["id"].(string)
	later := a.expect("POST", base+"/events/"+eventID+"/ticket-types", owner, map[string]any{
		"name": "Late entry", "price_minor": 1500, "quantity": 100, "max_per_order": 2, "sales_start": starts.Add(-24 * time.Hour),
	}, 201)["id"].(string)
	free := a.expect("POST", base+"/events/"+eventID+"/ticket-types", owner, map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 20, "max_per_order": 1}, 201)["id"].(string)
	a.expect("DELETE", base+"/events/"+eventID+"/ticket-types/"+free, owner, nil, 204)
	a.expect("DELETE", base+"/events/"+eventID+"/ticket-types/"+free, owner, nil, 404)

	published := a.expect("POST", base+"/events/"+eventID+"/publish", owner, nil, 200)
	if published["status"] != "published" || len(published["ticket_types"].([]any)) != 2 {
		t.Fatalf("published = %v", published)
	}
	a.expect("POST", base+"/events/"+eventID+"/publish", owner, nil, 200)

	page := a.expect("GET", "/public/events/"+slug, "", nil, 200)
	if page["organisation_name"] != "Night Owl Concerts" || page["time_zone"] != "Europe/Berlin" || page["venue"].(map[string]any)["address"] != "Kai 2" {
		t.Fatalf("page = %v", page)
	}
	status := map[string]string{}
	for _, tt := range page["ticket_types"].([]any) {
		tt := tt.(map[string]any)
		if _, shown := tt["quantity"]; shown {
			t.Fatal("the public page shows quantities")
		}
		status[tt["id"].(string)] = tt["sales_status"].(string)
	}
	if status[standing] != "on_sale" || status[later] != "not_started" {
		t.Fatalf("sales status = %v", status)
	}

	// Renaming keeps the address.
	event["name"] = "Sommernacht"
	if updated := a.expect("PUT", base+"/events/"+eventID, owner, event, 200); updated["slug"] != slug || updated["name"] != "Sommernacht" {
		t.Fatalf("updated = %v", updated)
	}

	if body = a.expect("DELETE", base+"/events/"+eventID, owner, nil, 409); errorCode(body) != "published" {
		t.Fatalf("body = %v", body)
	}
	if body = a.expect("DELETE", base+"/venues/"+venueID, owner, nil, 409); errorCode(body) != "in_use" {
		t.Fatalf("body = %v", body)
	}

	// A draft can be deleted, and then the venue too.
	other := a.expect("POST", base+"/events", owner, event, 201)["id"].(string)
	a.expect("DELETE", base+"/events/"+other, owner, nil, 204)
	a.expect("DELETE", base+"/events/"+other, owner, nil, 404)
	spare := a.expect("POST", base+"/venues", owner, map[string]any{"name": "Spare", "address": "Weg 3", "city": "Kiel", "country": "DE"}, 201)["id"].(string)
	a.expect("DELETE", base+"/venues/"+spare, owner, nil, 204)

	// The other organisation sees none of it, not even through its own paths.
	a.expect("GET", base+"/events/"+eventID, otherOwner, nil, 404)
	a.expect("GET", "/organisations/"+otherOrg+"/events/"+eventID, otherOwner, nil, 404)
	a.expect("PUT", "/organisations/"+otherOrg+"/venues/"+venueID, otherOwner, map[string]any{"name": "Mine", "address": "Kai 1", "city": "Hamburg", "country": "DE"}, 404)
	a.expect("DELETE", "/organisations/"+otherOrg+"/venues/"+venueID, otherOwner, nil, 404)
	a.expect("PUT", "/organisations/"+otherOrg+"/events/"+eventID+"/ticket-types/"+standing, otherOwner, ticket, 404)
}

func TestPublicEventsListUpcomingPublishedOnes(t *testing.T) {
	a := newTestAPI(t)
	owner := a.signUpVerified("owner@example.com", "owner password")
	org := a.createOrganisation(owner, "Night Owl Concerts")
	base := "/organisations/" + org
	venue := a.expect("POST", base+"/venues", owner, map[string]any{"name": "Harbour Hall", "address": "Kai 1", "city": "Hamburg", "country": "DE"}, 201)["id"].(string)

	// event creates an event starting in days, with tickets at these prices, and publishes it when asked.
	event := func(name string, days int, publish bool, prices ...int) (id, slug string) {
		starts := time.Now().Add(time.Duration(days) * 24 * time.Hour).UTC().Truncate(time.Second)
		created := a.expect("POST", base+"/events", owner, map[string]any{
			"venue_id": venue, "name": name, "starts_at": starts, "ends_at": starts.Add(3 * time.Hour), "time_zone": "Europe/Berlin", "currency": "EUR",
		}, 201)
		id, slug = created["id"].(string), created["slug"].(string)
		for i, price := range prices {
			a.expect("POST", base+"/events/"+id+"/ticket-types", owner, map[string]any{"name": fmt.Sprint("Ticket ", i), "price_minor": price, "quantity": 10, "max_per_order": 2}, 201)
		}
		if publish {
			a.expect("POST", base+"/events/"+id+"/publish", owner, nil, 200)
		}
		return id, slug
	}
	_, later := event("Later", 20, true, 3000, 1800, 2500)
	_, sooner := event("Sooner", 5, true, 0, 1200)
	event("Draft", 2, false, 1000)
	ended, _ := event("Ended", 3, true, 1000)
	if _, err := a.pool.Exec(context.Background(), "UPDATE events SET starts_at = now() - interval '2 days', ends_at = now() - interval '1 second' WHERE id = $1", ended); err != nil {
		t.Fatal(err)
	}
	// A published event whose ticket types were all deleted has nothing to sell, and no price to show.
	emptied, _ := event("Emptied", 4, true, 1000)
	ticketTypes := a.expect("GET", base+"/events/"+emptied, owner, nil, 200)["ticket_types"].([]any)
	a.expect("DELETE", base+"/events/"+emptied+"/ticket-types/"+ticketTypes[0].(map[string]any)["id"].(string), owner, nil, 204)

	list := a.list("/public/events", "")
	if len(list) != 2 || list[0]["slug"] != sooner || list[1]["slug"] != later {
		t.Fatalf("list = %v", list)
	}
	if list[0]["price_from_minor"] != float64(0) || list[1]["price_from_minor"] != float64(1800) {
		t.Fatalf("prices = %v, %v", list[0]["price_from_minor"], list[1]["price_from_minor"])
	}
	if list[1]["organisation_name"] != "Night Owl Concerts" || list[1]["venue"].(map[string]any)["city"] != "Hamburg" || list[1]["time_zone"] != "Europe/Berlin" {
		t.Fatalf("list[1] = %v", list[1])
	}
}

func TestDoorStaffOnlyLook(t *testing.T) {
	a := newTestAPI(t)
	owner := a.signUpVerified("owner@example.com", "owner password")
	staff := a.signUpVerified("door@example.com", "door password")
	org := a.createOrganisation(owner, "Club Nord")
	a.join(owner, org, "door@example.com", staff, "door_staff")
	base := "/organisations/" + org

	venue := a.expect("POST", base+"/venues", owner, map[string]any{"name": "Hall", "address": "Weg 1", "city": "Kiel", "country": "DE"}, 201)["id"].(string)
	starts := time.Now().Add(48 * time.Hour)
	event := map[string]any{"venue_id": venue, "name": "Night", "starts_at": starts, "ends_at": starts.Add(time.Hour), "time_zone": "UTC", "currency": "JPY"}
	eventID := a.expect("POST", base+"/events", owner, event, 201)["id"].(string)
	ticket := map[string]any{"name": "Entry", "price_minor": 3000, "quantity": 10, "max_per_order": 2}
	ticketID := a.expect("POST", base+"/events/"+eventID+"/ticket-types", owner, ticket, 201)["id"].(string)

	if venues := a.list(base+"/venues", staff); len(venues) != 1 {
		t.Fatalf("venues = %v", venues)
	}
	if events := a.list(base+"/events", staff); len(events) != 1 || events[0]["currency"] != "JPY" {
		t.Fatalf("events = %v", events)
	}
	a.expect("GET", base+"/events/"+eventID, staff, nil, 200)

	for _, req := range []struct {
		method, path string
		body         any
	}{
		{"POST", base + "/venues", map[string]any{"name": "Mine", "address": "Weg 2", "city": "Kiel", "country": "DE"}},
		{"PUT", base + "/venues/" + venue, map[string]any{"name": "Mine", "address": "Weg 2", "city": "Kiel", "country": "DE"}},
		{"DELETE", base + "/venues/" + venue, nil},
		{"POST", base + "/events", event},
		{"PUT", base + "/events/" + eventID, event},
		{"DELETE", base + "/events/" + eventID, nil},
		{"POST", base + "/events/" + eventID + "/publish", nil},
		{"POST", base + "/events/" + eventID + "/ticket-types", ticket},
		{"PUT", base + "/events/" + eventID + "/ticket-types/" + ticketID, ticket},
		{"DELETE", base + "/events/" + eventID + "/ticket-types/" + ticketID, nil},
	} {
		if body := a.expect(req.method, req.path, staff, req.body, 403); errorCode(body) != "forbidden" {
			t.Errorf("%s %s: %v", req.method, req.path, body)
		}
	}
}

func TestStartedEventsCantBePublished(t *testing.T) {
	a := newTestAPI(t)
	owner := a.signUpVerified("owner@example.com", "owner password")
	org := a.createOrganisation(owner, "Club Nord")
	base := "/organisations/" + org
	venue := a.expect("POST", base+"/venues", owner, map[string]any{"name": "Hall", "address": "Weg 1", "city": "Kiel", "country": "DE"}, 201)["id"].(string)
	starts := time.Now().Add(-time.Hour)
	eventID := a.expect("POST", base+"/events", owner, map[string]any{"venue_id": venue, "name": "Yesterday", "starts_at": starts, "ends_at": starts.Add(3 * time.Hour), "time_zone": "UTC", "currency": "EUR"}, 201)["id"].(string)
	a.expect("POST", base+"/events/"+eventID+"/ticket-types", owner, map[string]any{"name": "Entry", "price_minor": 0, "quantity": 1, "max_per_order": 1}, 201)
	if body := a.expect("POST", base+"/events/"+eventID+"/publish", owner, nil, 422); field(body, "starts_at") != "in_past" {
		t.Fatalf("body = %v", body)
	}
}

func TestNewSlug(t *testing.T) {
	for name, prefix := range map[string]string{
		"Sommerfest: Größe & Café!": "sommerfest-grosse-cafe-",
		"  ---  ":                   "event-",
		"東京ナイト":                     "event-",
		strings.Repeat("long ", 30): strings.TrimRight(strings.Repeat("long-", 12), "-") + "-",
	} {
		slug := newSlug(name)
		if !strings.HasPrefix(slug, prefix) || len(slug) != len(prefix)+8 || !slugPattern.MatchString(slug) {
			t.Errorf("newSlug(%q) = %q, want %q and 8 characters", name, slug, prefix)
		}
	}
	if first, second := newSlug("Same"), newSlug("Same"); first == second {
		t.Error("two slugs for the same name are equal")
	}
}

func TestSalesStatus(t *testing.T) {
	now := time.Date(2027, 6, 1, 12, 0, 0, 0, time.UTC)
	at := func(d time.Duration) *time.Time { v := now.Add(d); return &v }
	event := db.Event{StartsAt: now.Add(time.Hour), EndsAt: now.Add(3 * time.Hour)}
	for _, c := range []struct {
		start, end *time.Time
		event      db.Event
		want       SalesStatus
	}{
		{nil, nil, event, OnSale},
		{at(time.Minute), nil, event, NotStarted},
		{at(-time.Minute), at(time.Minute), event, OnSale},
		{nil, at(0), event, Ended},
		{nil, nil, db.Event{EndsAt: now}, Ended},
	} {
		if got := salesStatus(db.TicketType{SalesStart: c.start, SalesEnd: c.end}, c.event, now); got != c.want {
			t.Errorf("start %v end %v: %s, want %s", c.start, c.end, got, c.want)
		}
	}
}

func TestCodes(t *testing.T) {
	for code, want := range map[string]bool{"DE": true, "US": true, "de": false, "EU": false, "XX": false, "DEU": false} {
		if validCountry(code) != want {
			t.Errorf("validCountry(%q) != %v", code, want)
		}
	}
	for code, want := range map[string]bool{"EUR": true, "JPY": true, "eur": false, "ABC": false, "EURO": false} {
		if validCurrency(code) != want {
			t.Errorf("validCurrency(%q) != %v", code, want)
		}
	}
	for name, want := range map[string]bool{"Europe/Berlin": true, "UTC": true, "Asia/Kolkata": true, "": false, "Local": false, "Mars/Olympus": false} {
		if validTimeZone(name) != want {
			t.Errorf("validTimeZone(%q) != %v", name, want)
		}
	}
}
