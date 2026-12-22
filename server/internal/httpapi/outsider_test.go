package httpapi

import (
	"os"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
)

// organiserRoutes lists every method and path under /organisations/{organisationId}: those in
// api/openapi.yaml, and the ones registered beside the generated handler.
func organiserRoutes(t *testing.T) [][2]string {
	t.Helper()
	spec, err := os.ReadFile("../../../api/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	routes := [][2]string{
		{"GET", "/organisations/{organisationId}/events/{eventId}/live"},
		{"GET", "/organisations/{organisationId}/events/{eventId}/exports/orders.csv"},
		{"GET", "/organisations/{organisationId}/events/{eventId}/exports/attendees.csv"},
	}
	line := regexp.MustCompile(`^(?:  (/\S+):|    (get|post|put|patch|delete):)$`)
	path := ""
	for text := range strings.Lines(string(spec)) {
		switch m := line.FindStringSubmatch(strings.TrimRight(text, "\n")); {
		case m == nil:
		case m[1] != "":
			path = m[1]
		case strings.HasPrefix(path, "/organisations/{organisationId}"):
			routes = append(routes, [2]string{strings.ToUpper(m[2]), path})
		}
	}
	if len(routes) < 45 {
		t.Fatalf("only %d routes found: has the spec's layout changed?", len(routes))
	}
	return routes
}

// Every organiser route must answer someone from another organisation as if nothing were there:
// asked with the other organisation's ID, and with their own ID around the other's events and venues.
func TestOutsidersReachNothingOfAnOrganisation(t *testing.T) {
	a := newTestAPI(t)
	a.server.AI = &fakeModel{}
	e := a.publishedEvent(map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 10, "max_per_order": 4})
	theirs := strings.TrimPrefix(e.base, "/organisations/")
	var venue string
	if err := a.pool.QueryRow(t.Context(), "SELECT venue_id FROM events WHERE id = $1", e.id).Scan(&venue); err != nil {
		t.Fatal(err)
	}
	outsider := a.signUpVerified("outsider@example.com", "outsider password")
	own := a.createOrganisation(outsider, "Outsider Org")
	// Input that the routes checking it first accept, so what they refuse is the ID.
	input := map[string]any{"name": "Taken over", "address": "Weg 2", "city": "Bremen", "country": "DE"}
	input["venue_id"] = a.expect("POST", "/organisations/"+own+"/venues", outsider, input, 201)["id"]
	input["starts_at"], input["ends_at"] = time.Now().Add(48*time.Hour), time.Now().Add(50*time.Hour)
	input["time_zone"], input["currency"] = "Europe/Berlin", "EUR"

	fill := func(path, organisation string) string {
		return regexp.MustCompile(`\{\w+\}`).ReplaceAllStringFunc(path, func(name string) string {
			switch name {
			case "{organisationId}":
				return organisation
			case "{eventId}":
				return e.id
			case "{venueId}":
				return venue
			case "{language}":
				return "de"
			}
			return uuid.NewString()
		})
	}
	for _, route := range organiserRoutes(t) {
		method, path := route[0], route[1]
		var body any
		if method == "POST" || method == "PUT" {
			body = input
		}
		asked := map[string]string{"with their organisation": fill(path, theirs)}
		if strings.Contains(path, "{eventId}") || strings.Contains(path, "{venueId}") {
			asked["with the outsider's own"] = fill(path, own)
		}
		for how, url := range asked {
			if status, answer := a.send(method, url, outsider, body); status != 404 {
				t.Errorf("%s %s, %s: status %d, want 404 (%.120s)", method, path, how, status, answer)
			}
			if status, _ := a.send(method, url, "", body); status != 401 {
				t.Errorf("%s %s, not signed in: status %d, want 401", method, path, status)
			}
		}
	}
}
