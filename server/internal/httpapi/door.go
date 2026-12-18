package httpapi

import (
	"context"
	"encoding/base64"
	"slices"
	"strings"
	"time"

	"github.com/abdullahrather/doorline/server/internal/db"
	"github.com/abdullahrather/doorline/server/internal/tickets"
	"github.com/google/uuid"
)

// Checking tickets at the door: entrances, the list door devices keep, and their scans.

const maxScansPerSync = 500

// memberEvent finds the organisation's event when the signed-in person is a member, in any role.
func (s *Server) memberEvent(ctx context.Context, organisationID, eventID uuid.UUID) (db.Event, bool, error) {
	_, found, err := s.membership(ctx, organisationID)
	if err != nil || !found {
		return db.Event{}, false, err
	}
	event, err := s.queries().GetEvent(ctx, db.GetEventParams{OrganisationID: organisationID, ID: eventID})
	if isNoRows(err) {
		return event, false, nil
	}
	return event, err == nil, err
}

func (s *Server) ListEntrances(ctx context.Context, request ListEntrancesRequestObject) (ListEntrancesResponseObject, error) {
	event, found, err := s.memberEvent(ctx, request.OrganisationId, request.EventId)
	if err != nil {
		return nil, err
	}
	if !found {
		return ListEntrances404JSONResponse{notFound()}, nil
	}
	list, err := s.entrances(ctx, s.queries(), event.ID)
	if err != nil {
		return nil, err
	}
	return ListEntrances200JSONResponse(list), nil
}

func (s *Server) entrances(ctx context.Context, q *db.Queries, eventID uuid.UUID) ([]Entrance, error) {
	rows, err := q.ListEntrances(ctx, eventID)
	if err != nil {
		return nil, err
	}
	out := make([]Entrance, 0, len(rows))
	for _, r := range rows {
		out = append(out, Entrance{Id: r.Entrance.ID, Name: r.Entrance.Name, TicketTypeIds: r.TicketTypeIds})
	}
	return out, nil
}

func (s *Server) CreateEntrance(ctx context.Context, request CreateEntranceRequestObject) (CreateEntranceResponseObject, error) {
	event, status, err := s.editableEvent(ctx, request.OrganisationId, request.EventId)
	if err != nil {
		return nil, err
	}
	switch status {
	case eventNotFound:
		return CreateEntrance404JSONResponse{notFound()}, nil
	case eventForbidden:
		return CreateEntrance403JSONResponse{forbidden()}, nil
	}
	entrance, fields, err := s.saveEntrance(ctx, event.ID, nil, *request.Body)
	switch {
	case err != nil:
		return nil, err
	case fields != nil:
		return CreateEntrance422JSONResponse{invalid(fields)}, nil
	}
	return CreateEntrance201JSONResponse(entrance), nil
}

func (s *Server) UpdateEntrance(ctx context.Context, request UpdateEntranceRequestObject) (UpdateEntranceResponseObject, error) {
	event, status, err := s.editableEvent(ctx, request.OrganisationId, request.EventId)
	if err != nil {
		return nil, err
	}
	switch status {
	case eventNotFound:
		return UpdateEntrance404JSONResponse{notFound()}, nil
	case eventForbidden:
		return UpdateEntrance403JSONResponse{forbidden()}, nil
	}
	entrance, fields, err := s.saveEntrance(ctx, event.ID, &request.EntranceId, *request.Body)
	switch {
	case isNoRows(err):
		return UpdateEntrance404JSONResponse{notFound()}, nil
	case err != nil:
		return nil, err
	case fields != nil:
		return UpdateEntrance422JSONResponse{invalid(fields)}, nil
	}
	return UpdateEntrance200JSONResponse(entrance), nil
}

// saveEntrance adds an entrance, or changes the one with id, admitting the ticket types in the input.
func (s *Server) saveEntrance(ctx context.Context, eventID uuid.UUID, id *uuid.UUID, in EntranceInput) (Entrance, map[string]string, error) {
	name := strings.TrimSpace(in.Name)
	fields := map[string]string{}
	checkText(fields, "name", name, 80, true)
	if len(fields) > 0 {
		return Entrance{}, fields, nil
	}
	types := slices.Clone(in.TicketTypeIds)
	slices.SortFunc(types, func(a, b uuid.UUID) int { return strings.Compare(a.String(), b.String()) })
	types = slices.Compact(types)

	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return Entrance{}, nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	var entrance db.Entrance
	if id == nil {
		entrance, err = q.CreateEntrance(ctx, db.CreateEntranceParams{EventID: eventID, Name: name})
	} else {
		entrance, err = q.RenameEntrance(ctx, db.RenameEntranceParams{ID: *id, EventID: eventID, Name: name})
	}
	if isUniqueViolation(err) {
		return Entrance{}, map[string]string{"name": "taken"}, nil
	}
	if err != nil {
		return Entrance{}, nil, err
	}
	if err := q.ClearEntranceTicketTypes(ctx, entrance.ID); err != nil {
		return Entrance{}, nil, err
	}
	added, err := q.AddEntranceTicketTypes(ctx, db.AddEntranceTicketTypesParams{EntranceID: entrance.ID, EventID: eventID, TicketTypeIds: types})
	if err != nil {
		return Entrance{}, nil, err
	}
	if int(added) != len(types) {
		return Entrance{}, map[string]string{"ticket_type_ids": "invalid"}, nil
	}
	if err := tx.Commit(ctx); err != nil {
		return Entrance{}, nil, err
	}
	return Entrance{Id: entrance.ID, Name: entrance.Name, TicketTypeIds: types}, nil, nil
}

func (s *Server) DeleteEntrance(ctx context.Context, request DeleteEntranceRequestObject) (DeleteEntranceResponseObject, error) {
	event, status, err := s.editableEvent(ctx, request.OrganisationId, request.EventId)
	if err != nil {
		return nil, err
	}
	switch status {
	case eventNotFound:
		return DeleteEntrance404JSONResponse{notFound()}, nil
	case eventForbidden:
		return DeleteEntrance403JSONResponse{forbidden()}, nil
	}
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	// The lock syncs take, so an entrance doesn't go while scans at it are recorded.
	if err := q.LockEventCheckIns(ctx, event.ID.String()); err != nil {
		return nil, err
	}
	n, err := q.DeleteEntrance(ctx, db.DeleteEntranceParams{ID: request.EntranceId, EventID: event.ID})
	if err != nil {
		return nil, err
	}
	if n == 0 {
		return DeleteEntrance404JSONResponse{notFound()}, nil
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return DeleteEntrance204Response{}, nil
}

func (s *Server) GetDoorList(ctx context.Context, request GetDoorListRequestObject) (GetDoorListResponseObject, error) {
	event, found, err := s.memberEvent(ctx, request.OrganisationId, request.EventId)
	if err != nil {
		return nil, err
	}
	if !found {
		return GetDoorList404JSONResponse{notFound()}, nil
	}
	q := s.queries()
	out := DoorList{
		Event:     apiEvent(event),
		TicketKey: TicketKey{Algorithm: Ed25519, PublicKey: base64.RawURLEncoding.EncodeToString(tickets.PublicKey(event.TicketKeySeed))},
	}
	types, err := q.ListTicketTypes(ctx, event.ID)
	if err != nil {
		return nil, err
	}
	out.TicketTypes = make([]struct {
		Id   uuid.UUID `json:"id"`
		Name string    `json:"name"`
	}, len(types))
	for i, t := range types {
		out.TicketTypes[i].Id, out.TicketTypes[i].Name = t.ID, t.Name
	}
	if out.Entrances, err = s.entrances(ctx, q, event.ID); err != nil {
		return nil, err
	}
	rows, err := q.ListDoorTickets(ctx, event.ID)
	if err != nil {
		return nil, err
	}
	out.Tickets = make([]DoorTicket, len(rows))
	for i, r := range rows {
		out.Tickets[i] = DoorTicket{Id: r.ID, TicketTypeId: r.TicketTypeID, Version: int(r.Version), Status: DoorTicketStatus(r.Status), Holder: r.Holder}
		out.Tickets[i].Seat, _ = ticketSeat(r.SectionName, r.SeatRow, r.SeatNumber, r.SeatKind)
	}
	if out.CheckIns, out.Cursor, err = checkInsSince(ctx, q, event.ID, 0); err != nil {
		return nil, err
	}
	return GetDoorList200JSONResponse(out), nil
}

// checkInsSince lists an event's check-ins that changed after cursor, and the cursor after them.
func checkInsSince(ctx context.Context, q *db.Queries, eventID uuid.UUID, cursor int64) ([]CheckIn, int64, error) {
	rows, err := q.ListCheckIns(ctx, db.ListCheckInsParams{EventID: eventID, Seq: cursor})
	if err != nil {
		return nil, 0, err
	}
	out := make([]CheckIn, len(rows))
	for i, r := range rows {
		out[i] = apiCheckIn(r)
		cursor = r.Seq
	}
	return out, cursor, nil
}

func apiCheckIn(c db.CheckIn) CheckIn {
	return CheckIn{TicketId: c.TicketID, ScanId: c.ScanID, EntranceId: c.EntranceID, DeviceId: c.DeviceID, ScannedAt: c.ScannedAt}
}

func (s *Server) SyncScans(ctx context.Context, request SyncScansRequestObject) (SyncScansResponseObject, error) {
	event, found, err := s.memberEvent(ctx, request.OrganisationId, request.EventId)
	if err != nil {
		return nil, err
	}
	if !found {
		return SyncScans404JSONResponse{notFound()}, nil
	}
	in := request.Body
	fields := map[string]string{}
	checkText(fields, "device_id", strings.TrimSpace(in.DeviceId), 100, true)
	if len(in.Scans) > maxScansPerSync {
		fields["scans"] = "too_many"
	}
	if len(fields) > 0 {
		return SyncScans422JSONResponse{invalid(fields)}, nil
	}

	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	if err := q.LockEventCheckIns(ctx, event.ID.String()); err != nil {
		return nil, err
	}
	// Read under the lock, which removing an entrance takes too, so none goes while scans are recorded.
	entrances, err := s.entrances(ctx, q, event.ID)
	if err != nil {
		return nil, err
	}
	admits := map[uuid.UUID][]uuid.UUID{}
	for _, e := range entrances {
		admits[e.Id] = e.TicketTypeIds
	}
	now := time.Now()
	results := make([]ScanResult, 0, len(in.Scans))
	for _, scan := range in.Scans {
		result, err := s.checkIn(ctx, q, event.ID, strings.TrimSpace(in.DeviceId), scan, admits, now)
		if err != nil {
			return nil, err
		}
		results = append(results, result)
	}
	checkIns, cursor, err := checkInsSince(ctx, q, event.ID, in.Cursor)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	if len(in.Scans) > 0 {
		s.changed(ctx, event.ID)
	}
	return SyncScans200JSONResponse{Results: results, CheckIns: checkIns, Cursor: cursor}, nil
}

// checkIn records one scan, unless the ticket can't come in or an earlier scan checked it in.
func (s *Server) checkIn(ctx context.Context, q *db.Queries, eventID uuid.UUID, deviceID string, scan Scan, admits map[uuid.UUID][]uuid.UUID, now time.Time) (ScanResult, error) {
	result := ScanResult{ScanId: scan.Id, Result: ScanResultResultInvalid}
	t, err := q.GetTicket(ctx, scan.TicketId)
	if isNoRows(err) {
		return result, nil
	}
	if err != nil {
		return result, err
	}
	if t.EventID != eventID || t.Status != "valid" || int(t.Version) != scan.Version {
		return result, nil
	}
	if scan.EntranceId != nil {
		types, ok := admits[*scan.EntranceId]
		if !ok {
			// Removed since the device scanned offline: the scan counts, at no entrance.
			scan.EntranceId = nil
		} else if len(types) > 0 && !slices.Contains(types, t.TicketTypeID) {
			result.Result = ScanResultResultWrongEntrance
			return result, nil
		}
	}
	at := scan.ScannedAt
	if at.After(now) {
		at = now
	}
	err = q.CheckIn(ctx, db.CheckInParams{
		TicketID: t.ID, EventID: eventID, ScanID: scan.Id, EntranceID: scan.EntranceId, DeviceID: deviceID,
		ScannedBy: new(currentUser(ctx).ID), ScannedAt: at,
	})
	if err != nil {
		return result, err
	}
	c, err := q.GetCheckIn(ctx, t.ID)
	if err != nil {
		return result, err
	}
	in := apiCheckIn(c)
	result.CheckIn = &in
	if c.ScanID == scan.Id {
		result.Result = ScanResultResultCheckedIn
	} else {
		result.Result = ScanResultResultAlreadyUsed
	}
	return result, nil
}

func derefUUID(id *uuid.UUID) uuid.UUID {
	if id == nil {
		return uuid.Nil
	}
	return *id
}

func (s *Server) GetCheckInCounts(ctx context.Context, request GetCheckInCountsRequestObject) (GetCheckInCountsResponseObject, error) {
	event, found, err := s.memberEvent(ctx, request.OrganisationId, request.EventId)
	if err != nil {
		return nil, err
	}
	if !found {
		return GetCheckInCounts404JSONResponse{notFound()}, nil
	}
	q := s.queries()
	byType, err := q.CountCheckInsByTicketType(ctx, event.ID)
	if err != nil {
		return nil, err
	}
	byEntrance, err := q.CountCheckInsByEntrance(ctx, event.ID)
	if err != nil {
		return nil, err
	}
	entrances, err := s.entrances(ctx, q, event.ID)
	if err != nil {
		return nil, err
	}
	var out CheckInCounts
	out.TicketTypes = make([]struct {
		CheckedIn int       `json:"checked_in"`
		Id        uuid.UUID `json:"id"`
		Name      string    `json:"name"`
		Tickets   int       `json:"tickets"`
	}, len(byType))
	for i, t := range byType {
		out.TicketTypes[i].Id, out.TicketTypes[i].Name = t.ID, t.Name
		out.TicketTypes[i].Tickets, out.TicketTypes[i].CheckedIn = int(t.Tickets), int(t.CheckedIn)
		out.Tickets += int(t.Tickets)
		out.CheckedIn += int(t.CheckedIn)
	}
	counts := map[uuid.UUID]int{}
	for _, c := range byEntrance {
		counts[derefUUID(c.EntranceID)] = int(c.CheckedIn)
	}
	type entranceCount = struct {
		CheckedIn int        `json:"checked_in"`
		Id        *uuid.UUID `json:"id,omitempty"`
		Name      *string    `json:"name,omitempty"`
	}
	out.Entrances = make([]entranceCount, 0, len(entrances)+1)
	for _, e := range entrances {
		out.Entrances = append(out.Entrances, entranceCount{CheckedIn: counts[e.Id], Id: &e.Id, Name: &e.Name})
	}
	if n := counts[uuid.Nil]; n > 0 {
		out.Entrances = append(out.Entrances, entranceCount{CheckedIn: n})
	}
	return GetCheckInCounts200JSONResponse(out), nil
}
