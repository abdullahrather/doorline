package httpapi

import (
	"context"
	"encoding/csv"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/abdullahrather/doorline/server/internal/db"
)

// attendeePage is how many tickets the attendee list answers with at a time.
const attendeePage = 50

// exportPage is how many tickets the attendee export reads at a time, writing each batch out
// before reading the next, so a large event doesn't sit in memory whole.
const exportPage = 1000

func (s *Server) ListAttendees(ctx context.Context, request ListAttendeesRequestObject) (ListAttendeesResponseObject, error) {
	event, found, err := s.memberEvent(ctx, request.OrganisationId, request.EventId)
	if err != nil {
		return nil, err
	}
	if !found {
		return ListAttendees404JSONResponse{notFound()}, nil
	}
	after := uuid.Nil
	if request.Params.After != nil {
		after = *request.Params.After
	}
	query := ""
	if request.Params.Q != nil {
		query = strings.TrimSpace(*request.Params.Q)
	}
	rows, err := s.queries().ListAttendees(ctx, db.ListAttendeesParams{EventID: event.ID, After: after, Query: likeEscape(query), Max: attendeePage + 1})
	if err != nil {
		return nil, err
	}
	page := AttendeePage{Attendees: []Attendee{}}
	if len(rows) > attendeePage {
		rows = rows[:attendeePage]
		page.Next = &rows[attendeePage-1].ID
	}
	for _, row := range rows {
		seat, _ := ticketSeat(row.SectionName, row.SeatRow, row.SeatNumber, row.SeatKind)
		page.Attendees = append(page.Attendees, Attendee{
			TicketId: row.ID, OrderId: row.OrderID, TicketType: row.TicketType, Name: row.Name, Email: row.Email,
			Status: AttendeeStatus(row.Status), CheckedInAt: row.CheckedInAt, Entrance: row.Entrance, Seat: seat,
		})
	}
	return ListAttendees200JSONResponse(page), nil
}

// likeEscape makes text match itself in a LIKE pattern, where % and _ are wildcards.
func likeEscape(text string) string {
	return strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(text)
}

// exportOrders answers with the event's confirmed and refunded orders as a CSV file.
func (s *Server) exportOrders(w http.ResponseWriter, r *http.Request) {
	ctx, event, _, ok := s.memberRequest(w, r)
	if !ok {
		return
	}
	rows, err := s.queries().ExportOrders(ctx, event.ID)
	if err != nil {
		s.requestFailed(w, err)
		return
	}
	out := csvDownload(w, event, "orders")
	_ = out.Write([]string{"order_id", "created_at", "confirmed_at", "status", "name", "email", "items", "promo_code", "discount", "total", "refunded", "tax", "currency"})
	zone := eventZone(event)
	money := func(minor int64) string {
		return strings.TrimSuffix(formatMoney(minor, event.Currency, false), " "+event.Currency)
	}
	for _, o := range rows {
		_ = out.Write(csvSafe(
			o.ID.String(), o.CreatedAt.In(zone).Format(time.RFC3339), timeText(o.ConfirmedAt, zone), o.Status, o.Name, o.Email, o.Items,
			o.PromoCode, money(o.DiscountMinor), money(o.TotalMinor), money(o.RefundedMinor), money(o.TaxMinor), event.Currency,
		))
	}
	out.Flush()
}

// exportAttendees answers with every ticket of the event, whom it is for and its check-in, as a
// CSV file. It reads and writes the tickets in batches.
func (s *Server) exportAttendees(w http.ResponseWriter, r *http.Request) {
	ctx, event, _, ok := s.memberRequest(w, r)
	if !ok {
		return
	}
	zone := eventZone(event)
	var out *csv.Writer
	for after := uuid.Nil; ; {
		rows, err := s.queries().ListAttendees(ctx, db.ListAttendeesParams{EventID: event.ID, After: after, Max: exportPage})
		if err != nil {
			if out == nil {
				s.requestFailed(w, err)
			} else if ctx.Err() == nil {
				// The file has begun: all that's left is to end it short, which the reader sees.
				s.Log.Error("attendee export failed", "event", event.ID, "err", err)
				panic(http.ErrAbortHandler)
			}
			return
		}
		if out == nil {
			out = csvDownload(w, event, "attendees")
			// Seat columns come last, so files read by position before seats keep working.
			_ = out.Write([]string{"ticket_id", "ticket_type", "status", "name", "email", "order_id", "checked_in_at", "entrance", "section", "row", "seat"})
		}
		for _, a := range rows {
			entrance := ""
			if a.Entrance != nil {
				entrance = *a.Entrance
			}
			seat, _ := ticketSeat(a.SectionName, a.SeatRow, a.SeatNumber, a.SeatKind)
			section, row, number := "", "", ""
			if seat != nil {
				section, row, number = seat.Section, seat.Row, seat.Number
			}
			_ = out.Write(csvSafe(a.ID.String(), a.TicketType, a.Status, a.Name, a.Email, a.OrderID.String(), timeText(a.CheckedInAt, zone), entrance, section, row, number))
		}
		out.Flush()
		if len(rows) < exportPage {
			return
		}
		after = rows[len(rows)-1].ID
	}
}

// csvDownload starts a CSV file named after the event and what it holds.
func csvDownload(w http.ResponseWriter, event db.Event, what string) *csv.Writer {
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s-%s.csv"`, event.Slug, what))
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	// The byte order mark tells spreadsheet apps the file is UTF-8, so names such as "Krüger" open intact.
	_, _ = w.Write([]byte("\uFEFF"))
	return csv.NewWriter(w)
}

// csvSafe keeps cells that buyers wrote, such as names, from running as formulas when the file
// is opened in a spreadsheet: a cell starting with = + - @ or a tab or return gets a ' before it.
func csvSafe(cells ...string) []string {
	for i, cell := range cells {
		if cell != "" && strings.ContainsRune("=+-@\t\r", rune(cell[0])) {
			cells[i] = "'" + cell
		}
	}
	return cells
}

func eventZone(event db.Event) *time.Location {
	if zone, err := time.LoadLocation(event.TimeZone); err == nil {
		return zone
	}
	return time.UTC
}

func timeText(at *time.Time, zone *time.Location) string {
	if at == nil {
		return ""
	}
	return at.In(zone).Format(time.RFC3339)
}
