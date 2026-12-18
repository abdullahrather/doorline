package httpapi

import (
	"context"
	"math"
	"strings"

	"github.com/google/uuid"

	"github.com/abdullahrather/doorline/server/internal/db"
	"github.com/abdullahrather/doorline/server/internal/tickets"
)

// Seat maps: venues' sections of seats, and which of them an event has sold.

const (
	maxSectionSeats = 5_000
	maxSeatPlace    = 10_000
)

type venueAccessLevel int

const (
	venueNotFound venueAccessLevel = iota
	venueReadOnly
	venueEditable
)

// venueAccess finds the organisation's venue and whether the signed-in person may change it.
func (s *Server) venueAccess(ctx context.Context, organisationID, venueID uuid.UUID) (venueAccessLevel, error) {
	m, found, err := s.membership(ctx, organisationID)
	if err != nil || !found {
		return venueNotFound, err
	}
	if _, err := s.queries().GetVenue(ctx, db.GetVenueParams{OrganisationID: organisationID, ID: venueID}); isNoRows(err) {
		return venueNotFound, nil
	} else if err != nil {
		return venueNotFound, err
	}
	if !canEdit(m.Role) {
		return venueReadOnly, nil
	}
	return venueEditable, nil
}

func (s *Server) ListSections(ctx context.Context, request ListSectionsRequestObject) (ListSectionsResponseObject, error) {
	access, err := s.venueAccess(ctx, request.OrganisationId, request.VenueId)
	if err != nil {
		return nil, err
	}
	if access == venueNotFound {
		return ListSections404JSONResponse{notFound()}, nil
	}
	q := s.queries()
	sections, err := q.ListSections(ctx, request.VenueId)
	if err != nil {
		return nil, err
	}
	seats, err := q.ListVenueSeats(ctx, request.VenueId)
	if err != nil {
		return nil, err
	}
	bySection := map[uuid.UUID][]Seat{}
	for _, seat := range seats {
		bySection[seat.SectionID] = append(bySection[seat.SectionID], apiSeat(seat))
	}
	out := make(ListSections200JSONResponse, 0, len(sections))
	for _, section := range sections {
		out = append(out, Section{Id: section.ID, Name: section.Name, Seats: orEmpty(bySection[section.ID])})
	}
	return out, nil
}

func (s *Server) CreateSection(ctx context.Context, request CreateSectionRequestObject) (CreateSectionResponseObject, error) {
	access, err := s.venueAccess(ctx, request.OrganisationId, request.VenueId)
	switch {
	case err != nil:
		return nil, err
	case access == venueNotFound:
		return CreateSection404JSONResponse{notFound()}, nil
	case access == venueReadOnly:
		return CreateSection403JSONResponse{forbidden()}, nil
	}
	in, fields := sectionInput(*request.Body)
	if len(fields) > 0 {
		return CreateSection422JSONResponse{invalid(fields)}, nil
	}
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	section, err := q.CreateSection(ctx, db.CreateSectionParams{VenueID: request.VenueId, Name: in.Name})
	if isUniqueViolation(err) {
		return CreateSection422JSONResponse{invalid(map[string]string{"name": "taken"})}, nil
	}
	if err != nil {
		return nil, err
	}
	out, err := saveSeats(ctx, q, section, in.Seats)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return CreateSection201JSONResponse(out), nil
}

func (s *Server) UpdateSection(ctx context.Context, request UpdateSectionRequestObject) (UpdateSectionResponseObject, error) {
	access, err := s.venueAccess(ctx, request.OrganisationId, request.VenueId)
	switch {
	case err != nil:
		return nil, err
	case access == venueNotFound:
		return UpdateSection404JSONResponse{notFound()}, nil
	case access == venueReadOnly:
		return UpdateSection403JSONResponse{forbidden()}, nil
	}
	in, fields := sectionInput(*request.Body)
	if len(fields) > 0 {
		return UpdateSection422JSONResponse{invalid(fields)}, nil
	}
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	if _, err := q.LockSection(ctx, db.LockSectionParams{VenueID: request.VenueId, ID: request.SectionId}); isNoRows(err) {
		return UpdateSection404JSONResponse{notFound()}, nil
	} else if err != nil {
		return nil, err
	}
	section, err := q.RenameSection(ctx, db.RenameSectionParams{VenueID: request.VenueId, ID: request.SectionId, Name: in.Name})
	if isUniqueViolation(err) {
		return UpdateSection422JSONResponse{invalid(map[string]string{"name": "taken"})}, nil
	}
	if err != nil {
		return nil, err
	}
	if err := q.DeleteStaleSectionClaims(ctx, section.ID); err != nil {
		return nil, err
	}
	rows, numbers := make([]string, len(in.Seats)), make([]string, len(in.Seats))
	for i, seat := range in.Seats {
		rows[i], numbers[i] = seat.Row, seat.Number
	}
	err = q.DeleteSeatsBesides(ctx, db.DeleteSeatsBesidesParams{SectionID: section.ID, RowLabels: rows, Numbers: numbers})
	if isForeignKeyViolation(err) {
		return UpdateSection409JSONResponse{Code: "in_use", Message: "A seat left out was sold or is held."}, nil
	}
	if err != nil {
		return nil, err
	}
	out, err := saveSeats(ctx, q, section, in.Seats)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return UpdateSection200JSONResponse(out), nil
}

func (s *Server) DeleteSection(ctx context.Context, request DeleteSectionRequestObject) (DeleteSectionResponseObject, error) {
	access, err := s.venueAccess(ctx, request.OrganisationId, request.VenueId)
	switch {
	case err != nil:
		return nil, err
	case access == venueNotFound:
		return DeleteSection404JSONResponse{notFound()}, nil
	case access == venueReadOnly:
		return DeleteSection403JSONResponse{forbidden()}, nil
	}
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	if _, err := q.LockSection(ctx, db.LockSectionParams{VenueID: request.VenueId, ID: request.SectionId}); isNoRows(err) {
		return DeleteSection404JSONResponse{notFound()}, nil
	} else if err != nil {
		return nil, err
	}
	if err := q.DeleteStaleSectionClaims(ctx, request.SectionId); err != nil {
		return nil, err
	}
	_, err = q.DeleteSection(ctx, db.DeleteSectionParams{VenueID: request.VenueId, ID: request.SectionId})
	if isForeignKeyViolation(err) {
		return DeleteSection409JSONResponse{Code: "in_use", Message: "A ticket type sells its seats, or one was sold or is held."}, nil
	}
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return DeleteSection204Response{}, nil
}

// saveSeats writes a section's seats, keeping the IDs of those whose row and number it already had.
func saveSeats(ctx context.Context, q *db.Queries, section db.SeatSection, seats []SeatInput) (Section, error) {
	p := db.UpsertSeatsParams{SectionID: section.ID}
	for i, seat := range seats {
		p.RowLabels = append(p.RowLabels, seat.Row)
		p.Numbers = append(p.Numbers, seat.Number)
		p.Xs = append(p.Xs, seat.X)
		p.Ys = append(p.Ys, seat.Y)
		p.Kinds = append(p.Kinds, string(*seat.Kind))
		p.Positions = append(p.Positions, int32(i))
	}
	if err := q.UpsertSeats(ctx, p); err != nil {
		return Section{}, err
	}
	rows, err := q.ListSectionSeats(ctx, section.ID)
	if err != nil {
		return Section{}, err
	}
	out := Section{Id: section.ID, Name: section.Name, Seats: make([]Seat, 0, len(rows))}
	for _, seat := range rows {
		out.Seats = append(out.Seats, apiSeat(seat))
	}
	return out, nil
}

// sectionInput trims a section and checks it. Its name fits a ticket code's length byte with room to spare.
func sectionInput(in SectionInput) (SectionInput, map[string]string) {
	fields := map[string]string{}
	in.Name = strings.TrimSpace(in.Name)
	checkLine(fields, "name", in.Name, 40, true)
	switch {
	case len(in.Seats) == 0:
		fields["seats"] = "required"
	case len(in.Seats) > maxSectionSeats:
		fields["seats"] = "invalid"
	}
	type place struct{ row, number string }
	seen := make(map[place]bool, len(in.Seats))
	for i := range in.Seats {
		seat := &in.Seats[i]
		seat.Row, seat.Number = strings.TrimSpace(seat.Row), strings.TrimSpace(seat.Number)
		if seat.Kind == nil {
			standard := Standard
			seat.Kind = &standard
		}
		check := map[string]string{}
		checkLine(check, "row", seat.Row, 10, true)
		checkLine(check, "number", seat.Number, 10, true)
		key := place{seat.Row, seat.Number}
		if len(check) > 0 || seen[key] || !seat.Kind.Valid() || !onMap(seat.X) || !onMap(seat.Y) {
			fields["seats"] = "invalid"
		}
		seen[key] = true
	}
	return in, fields
}

// sameSections reports whether a ticket type's sections, as a set, are those in ids (each once).
func sameSections(had map[uuid.UUID]bool, ids []uuid.UUID) bool {
	if len(had) != len(ids) {
		return false
	}
	for _, id := range ids {
		if !had[id] {
			return false
		}
	}
	return true
}

func onMap(v float64) bool { return !math.IsNaN(v) && v >= 0 && v <= maxSeatPlace }

func apiSeat(s db.Seat) Seat {
	return Seat{Id: s.ID, Row: s.RowLabel, Number: s.Number, X: s.X, Y: s.Y, Kind: SeatKind(s.Kind)}
}

func orEmpty[T any](list []T) []T {
	if list == nil {
		return []T{}
	}
	return list
}

// ticketSeat is a ticket's seat for the API and for its code, from a query's nullable seat columns.
func ticketSeat(section, row, number, kind *string) (*TicketSeat, tickets.Seat) {
	if section == nil || row == nil || number == nil || kind == nil {
		return nil, tickets.Seat{}
	}
	return &TicketSeat{Section: *section, Row: *row, Number: *number, Kind: SeatKind(*kind)},
		tickets.Seat{Section: *section, Row: *row, Number: *number}
}

func (s *Server) GetPublicSeats(ctx context.Context, request GetPublicSeatsRequestObject) (GetPublicSeatsResponseObject, error) {
	q := s.queries()
	row, err := q.GetPublishedEvent(ctx, request.Slug)
	if isNoRows(err) {
		return GetPublicSeats404JSONResponse{notFound()}, nil
	}
	if err != nil {
		return nil, err
	}
	sections, err := q.ListEventSections(ctx, row.Event.ID)
	if err != nil {
		return nil, err
	}
	seats, err := q.ListEventSeats(ctx, row.Event.ID)
	if err != nil {
		return nil, err
	}
	taken, err := q.TakenSeats(ctx, row.Event.ID)
	if err != nil {
		return nil, err
	}
	status := make(map[uuid.UUID]PublicSeatStatus, len(taken))
	for _, t := range taken {
		status[t.SeatID] = Held
		if t.Sold {
			status[t.SeatID] = Sold
		}
	}
	bySection := map[uuid.UUID][]PublicSeat{}
	for _, seat := range seats {
		st, ok := status[seat.ID]
		if !ok {
			st = Available
		}
		bySection[seat.SectionID] = append(bySection[seat.SectionID], PublicSeat{
			Id: seat.ID, Row: seat.RowLabel, Number: seat.Number, X: seat.X, Y: seat.Y, Kind: SeatKind(seat.Kind), Status: st,
		})
	}
	out := GetPublicSeats200JSONResponse{Sections: make([]PublicSection, 0, len(sections))}
	for _, section := range sections {
		out.Sections = append(out.Sections, PublicSection{
			Id: section.ID, Name: section.Name, TicketTypeIds: section.TicketTypeIds, Seats: orEmpty(bySection[section.ID]),
		})
	}
	return out, nil
}

// typeSections maps each of an event's seated ticket types to the sections whose seats it sells.
func typeSections(ctx context.Context, q *db.Queries, eventID uuid.UUID) (map[uuid.UUID]map[uuid.UUID]bool, error) {
	rows, err := q.ListEventTicketTypeSections(ctx, eventID)
	if err != nil {
		return nil, err
	}
	out := map[uuid.UUID]map[uuid.UUID]bool{}
	for _, r := range rows {
		if out[r.TicketTypeID] == nil {
			out[r.TicketTypeID] = map[uuid.UUID]bool{}
		}
		out[r.TicketTypeID][r.SectionID] = true
	}
	return out, nil
}

// checkSeats checks the seats an order asks for, with the event's ticket types locked: each must be
// one its ticket type sells, chosen once, and free. Claims that no longer count are cleared first, so
// the seats they held can be taken; the order's transaction undoes that if the order fails.
func checkSeats(ctx context.Context, q *db.Queries, eventID uuid.UUID, sections map[uuid.UUID]map[uuid.UUID]bool,
	seatsFor map[uuid.UUID][]uuid.UUID, fields map[string]string) error {
	var all []uuid.UUID
	typeOf := map[uuid.UUID]uuid.UUID{}
	for typeID, seats := range seatsFor {
		for _, seat := range seats {
			if _, twice := typeOf[seat]; twice {
				fields[seat.String()] = "twice"
				continue
			}
			typeOf[seat] = typeID
			all = append(all, seat)
		}
	}
	if len(all) == 0 {
		return nil
	}
	found, err := q.SeatSections(ctx, all)
	if err != nil {
		return err
	}
	sectionOf := make(map[uuid.UUID]uuid.UUID, len(found))
	for _, f := range found {
		sectionOf[f.ID] = f.SectionID
	}
	for _, seat := range all {
		section, ok := sectionOf[seat]
		if !ok || !sections[typeOf[seat]][section] {
			fields[seat.String()] = "not_found"
		}
	}
	if err := q.DeleteStaleSeatClaims(ctx, db.DeleteStaleSeatClaimsParams{EventID: eventID, SeatIds: all}); err != nil {
		return err
	}
	claimed, err := q.ClaimedSeats(ctx, db.ClaimedSeatsParams{EventID: eventID, SeatIds: all})
	if err != nil {
		return err
	}
	for _, seat := range claimed {
		fields[seat.String()] = "taken"
	}
	return nil
}

// orderSeats lists the seats an order holds or bought.
func (s *Server) orderSeats(ctx context.Context, orderID uuid.UUID) ([]OrderSeat, error) {
	rows, err := s.queries().ListOrderSeats(ctx, orderID)
	if err != nil {
		return nil, err
	}
	out := make([]OrderSeat, 0, len(rows))
	for _, r := range rows {
		out = append(out, OrderSeat{SeatId: r.SeatID, TicketTypeId: r.TicketTypeID,
			Seat: TicketSeat{Section: r.SectionName, Row: r.RowLabel, Number: r.Number, Kind: SeatKind(r.Kind)}})
	}
	return out, nil
}

// seatsStillHeld reports whether no other order took an expired order's seats.
func seatsStillHeld(ctx context.Context, q *db.Queries, orderID uuid.UUID) (bool, error) {
	missing, err := q.MissingOrderSeats(ctx, orderID)
	return missing == 0, err
}
