package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/abdullahrather/doorline/server/internal/auth"
	"github.com/abdullahrather/doorline/server/internal/db"
)

func (s *Server) GetEventReport(ctx context.Context, request GetEventReportRequestObject) (GetEventReportResponseObject, error) {
	event, found, err := s.memberEvent(ctx, request.OrganisationId, request.EventId)
	if err != nil {
		return nil, err
	}
	if !found {
		return GetEventReport404JSONResponse{notFound()}, nil
	}
	report, err := s.eventReport(ctx, event)
	if err != nil {
		return nil, err
	}
	return GetEventReport200JSONResponse(report), nil
}

// eventReport counts the event's sales and check-ins as they are now.
func (s *Server) eventReport(ctx context.Context, event db.Event) (EventReport, error) {
	q := s.queries()
	report := EventReport{
		GeneratedAt: time.Now().UTC(), Currency: event.Currency, TimeZone: event.TimeZone,
		TicketTypes: []ReportTicketType{}, Days: []ReportDay{}, CheckIns: []ReportCheckIns{}, Entrances: []ReportEntrance{},
	}
	types, err := q.ReportTicketTypes(ctx, event.ID)
	if err != nil {
		return report, err
	}
	for _, t := range types {
		report.TicketTypes = append(report.TicketTypes, ReportTicketType{
			Id: t.ID, Name: t.Name, Capacity: int(t.Quantity), Sold: int(t.Sold), Held: int(t.Held), CheckedIn: int(t.CheckedIn), RevenueMinor: t.RevenueMinor,
		})
		report.Totals.Capacity += int(t.Quantity)
		report.Totals.Sold += int(t.Sold)
		report.Totals.Held += int(t.Held)
		report.Totals.CheckedIn += int(t.CheckedIn)
	}
	money, err := q.ReportMoney(ctx, event.ID)
	if err != nil {
		return report, err
	}
	report.Totals.RevenueMinor, report.Totals.RefundedMinor = money.RevenueMinor, money.RefundedMinor

	byDay := map[time.Time]*ReportDay{}
	day := func(d time.Time) *ReportDay {
		if byDay[d] == nil {
			byDay[d] = &ReportDay{Date: openapi_types.Date{Time: d}}
		}
		return byDay[d]
	}
	tickets, err := q.ReportTicketsByDay(ctx, db.ReportTicketsByDayParams{EventID: event.ID, TimeZone: event.TimeZone})
	if err != nil {
		return report, err
	}
	for _, t := range tickets {
		day(t.Day.Time).Tickets = int(t.Tickets)
	}
	revenue, err := q.ReportRevenueByDay(ctx, db.ReportRevenueByDayParams{EventID: event.ID, TimeZone: event.TimeZone})
	if err != nil {
		return report, err
	}
	for _, r := range revenue {
		day(r.Day.Time).RevenueMinor = r.RevenueMinor
	}
	for _, d := range byDay {
		report.Days = append(report.Days, *d)
	}
	slices.SortFunc(report.Days, func(a, b ReportDay) int { return a.Date.Compare(b.Date.Time) })

	checkIns, err := q.ReportCheckIns(ctx, event.ID)
	if err != nil {
		return report, err
	}
	for _, c := range checkIns {
		report.CheckIns = append(report.CheckIns, ReportCheckIns{EntranceId: c.EntranceID, At: c.At.UTC(), Count: int(c.CheckIns)})
	}
	entrances, err := q.ListEntrances(ctx, event.ID)
	if err != nil {
		return report, err
	}
	for _, e := range entrances {
		report.Entrances = append(report.Entrances, ReportEntrance{Id: e.Entrance.ID, Name: e.Entrance.Name})
	}
	return report, nil
}

// changed tells the event's live dashboards to refresh. A failure is only logged: they refresh
// on their own every half minute too.
func (s *Server) changed(ctx context.Context, eventID uuid.UUID) {
	if err := s.Live.Changed(context.WithoutCancel(ctx), eventID); err != nil {
		s.Log.Warn("live update not sent", "event", eventID, "err", err)
	}
}

const (
	// liveEvery is how often the stream sends a report with no change, so holds that ran out show.
	liveEvery = 30 * time.Second
	// liveGap is the least time between two reports, so a rush doesn't flood the dashboard.
	liveGap = time.Second
)

// sessionRequest checks the bearer token of a request that the strict handlers don't serve, such
// as a stream or a download. It answers the request itself when there is no session, and then ok
// is false.
func (s *Server) sessionRequest(w http.ResponseWriter, r *http.Request) (ctx context.Context, hash []byte, ok bool) {
	ctx = r.Context()
	token, found := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !found || token == "" {
		writeError(w, http.StatusUnauthorized, "unauthenticated", "Sign in first.", nil)
		return ctx, nil, false
	}
	hash = auth.HashToken(token)
	row, err := s.queries().GetSessionUser(ctx, hash)
	if isNoRows(err) {
		writeError(w, http.StatusUnauthorized, "unauthenticated", "The token is unknown or expired.", nil)
		return ctx, nil, false
	}
	if err != nil {
		s.requestFailed(w, err)
		return ctx, nil, false
	}
	return context.WithValue(ctx, userKey, row.User), hash, true
}

// memberRequest is sessionRequest for a path with an event: its person has to belong to the
// event's organisation too.
func (s *Server) memberRequest(w http.ResponseWriter, r *http.Request) (ctx context.Context, event db.Event, hash []byte, ok bool) {
	ctx, hash, ok = s.sessionRequest(w, r)
	if !ok {
		return ctx, event, nil, false
	}
	organisationID, err1 := uuid.Parse(r.PathValue("organisationId"))
	eventID, err2 := uuid.Parse(r.PathValue("eventId"))
	if err1 != nil || err2 != nil {
		writeError(w, http.StatusNotFound, "not_found", "Not found.", nil)
		return ctx, event, nil, false
	}
	event, found, err := s.memberEvent(ctx, organisationID, eventID)
	if err != nil {
		s.requestFailed(w, err)
		return ctx, event, nil, false
	}
	if !found {
		writeError(w, http.StatusNotFound, "not_found", "Not found.", nil)
		return ctx, event, nil, false
	}
	return ctx, event, hash, true
}

// liveReport streams the event's report as server-sent events; see getEventReport in the API spec.
// It isn't a generated route: those write the whole answer at once and can't stream.
func (s *Server) liveReport(w http.ResponseWriter, r *http.Request) {
	ctx, event, hash, ok := s.memberRequest(w, r)
	if !ok {
		return
	}
	organisationID, eventID := event.OrganisationID, event.ID
	changes, err := s.Live.Follow(ctx, event.ID)
	if err != nil {
		s.requestFailed(w, err)
		return
	}

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	rc := http.NewResponseController(w)
	var last time.Time
	// allowed asks again whether the session and the membership still hold, so a stream ends
	// once its reader logs out, the session runs out or they leave the organisation.
	allowed := func() (bool, error) {
		if _, err := s.queries().GetSessionUser(ctx, hash); err != nil {
			return false, notRows(err)
		}
		_, found, err := s.memberEvent(ctx, organisationID, eventID)
		return found, err
	}
	send := func() bool {
		ok, err := allowed()
		if !ok {
			if err != nil && ctx.Err() == nil {
				s.Log.Error("live report failed", "event", event.ID, "err", err)
			}
			return false
		}
		report, err := s.eventReport(ctx, event)
		if err != nil {
			if ctx.Err() == nil {
				s.Log.Error("live report failed", "event", event.ID, "err", err)
			}
			return false
		}
		data, _ := json.Marshal(report)
		if _, err := fmt.Fprintf(w, "event: report\ndata: %s\n\n", data); err != nil {
			return false
		}
		last = time.Now()
		return rc.Flush() == nil
	}
	if !send() {
		return
	}
	every := time.NewTicker(liveEvery)
	defer every.Stop()
	// later fires once a change has waited out liveGap; nil while nothing waits.
	var later <-chan time.Time
	for {
		select {
		case <-ctx.Done():
			return
		case <-s.streamsEnded():
			return
		case <-changes:
			if later == nil {
				later = time.After(max(0, liveGap-time.Since(last)))
			}
		case <-later:
			later = nil
			if !send() {
				return
			}
		case <-every.C:
			if !send() {
				return
			}
		}
	}
}

// notRows is err unless it only says there was no row.
func notRows(err error) error {
	if isNoRows(err) {
		return nil
	}
	return err
}

func (s *Server) requestFailed(w http.ResponseWriter, err error) {
	s.Log.Error("request failed", "err", err)
	writeError(w, http.StatusInternalServerError, "internal", "Something went wrong.", nil)
}
