package httpapi

import (
	"context"
	"crypto/rand"
	"errors"
	"regexp"
	"strings"
	"time"
	"unicode"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"golang.org/x/text/currency"
	"golang.org/x/text/language"
	"golang.org/x/text/unicode/norm"

	"github.com/abdullahrather/doorline/server/internal/db"
)

const maxEventLength = 31 * 24 * time.Hour

// Venues

func (s *Server) ListVenues(ctx context.Context, request ListVenuesRequestObject) (ListVenuesResponseObject, error) {
	_, found, err := s.membership(ctx, request.OrganisationId)
	if err != nil {
		return nil, err
	}
	if !found {
		return ListVenues404JSONResponse{notFound()}, nil
	}
	venues, err := s.queries().ListVenues(ctx, request.OrganisationId)
	if err != nil {
		return nil, err
	}
	list := make(ListVenues200JSONResponse, 0, len(venues))
	for _, v := range venues {
		list = append(list, apiVenue(v))
	}
	return list, nil
}

func (s *Server) CreateVenue(ctx context.Context, request CreateVenueRequestObject) (CreateVenueResponseObject, error) {
	m, found, err := s.membership(ctx, request.OrganisationId)
	if err != nil {
		return nil, err
	}
	if !found {
		return CreateVenue404JSONResponse{notFound()}, nil
	}
	if !canEdit(m.Role) {
		return CreateVenue403JSONResponse{forbidden()}, nil
	}
	in, fields := venueInput(*request.Body)
	if len(fields) > 0 {
		return CreateVenue422JSONResponse{invalid(fields)}, nil
	}
	venue, err := s.queries().CreateVenue(ctx, db.CreateVenueParams{OrganisationID: m.Organisation.ID, Name: in.Name, Address: in.Address, City: in.City, Country: in.Country})
	if err != nil {
		return nil, err
	}
	return CreateVenue201JSONResponse(apiVenue(venue)), nil
}

func (s *Server) UpdateVenue(ctx context.Context, request UpdateVenueRequestObject) (UpdateVenueResponseObject, error) {
	m, found, err := s.membership(ctx, request.OrganisationId)
	if err != nil {
		return nil, err
	}
	if !found {
		return UpdateVenue404JSONResponse{notFound()}, nil
	}
	if !canEdit(m.Role) {
		return UpdateVenue403JSONResponse{forbidden()}, nil
	}
	in, fields := venueInput(*request.Body)
	if len(fields) > 0 {
		return UpdateVenue422JSONResponse{invalid(fields)}, nil
	}
	venue, err := s.queries().UpdateVenue(ctx, db.UpdateVenueParams{
		OrganisationID: m.Organisation.ID, ID: request.VenueId, Name: in.Name, Address: in.Address, City: in.City, Country: in.Country,
	})
	if isNoRows(err) {
		return UpdateVenue404JSONResponse{notFound()}, nil
	}
	if err != nil {
		return nil, err
	}
	return UpdateVenue200JSONResponse(apiVenue(venue)), nil
}

func (s *Server) DeleteVenue(ctx context.Context, request DeleteVenueRequestObject) (DeleteVenueResponseObject, error) {
	m, found, err := s.membership(ctx, request.OrganisationId)
	if err != nil {
		return nil, err
	}
	if !found {
		return DeleteVenue404JSONResponse{notFound()}, nil
	}
	if !canEdit(m.Role) {
		return DeleteVenue403JSONResponse{forbidden()}, nil
	}
	inUse := DeleteVenue409JSONResponse{Code: "in_use", Message: "An event takes place at this venue."}
	q := s.queries()
	used, err := q.VenueHasEvents(ctx, db.VenueHasEventsParams{OrganisationID: m.Organisation.ID, VenueID: request.VenueId})
	if err != nil {
		return nil, err
	}
	if used {
		return inUse, nil
	}
	deleted, err := q.DeleteVenue(ctx, db.DeleteVenueParams{OrganisationID: m.Organisation.ID, ID: request.VenueId})
	if isForeignKeyViolation(err) { // an event was added in the meantime
		return inUse, nil
	}
	if err != nil {
		return nil, err
	}
	if deleted == 0 {
		return DeleteVenue404JSONResponse{notFound()}, nil
	}
	return DeleteVenue204Response{}, nil
}

func venueInput(in VenueInput) (VenueInput, map[string]string) {
	in = VenueInput{
		Name:    strings.TrimSpace(in.Name),
		Address: strings.TrimSpace(in.Address),
		City:    strings.TrimSpace(in.City),
		Country: strings.TrimSpace(in.Country),
	}
	fields := map[string]string{}
	checkLine(fields, "name", in.Name, 100, true)
	checkLine(fields, "address", in.Address, 200, true)
	checkLine(fields, "city", in.City, 100, true)
	if !validCountry(in.Country) {
		fields["country"] = "invalid"
	}
	return in, fields
}

func apiVenue(v db.Venue) Venue {
	return Venue{Id: v.ID, Name: v.Name, Address: v.Address, City: v.City, Country: v.Country}
}

// Events

func (s *Server) ListEvents(ctx context.Context, request ListEventsRequestObject) (ListEventsResponseObject, error) {
	_, found, err := s.membership(ctx, request.OrganisationId)
	if err != nil {
		return nil, err
	}
	if !found {
		return ListEvents404JSONResponse{notFound()}, nil
	}
	events, err := s.queries().ListEvents(ctx, request.OrganisationId)
	if err != nil {
		return nil, err
	}
	list := make(ListEvents200JSONResponse, 0, len(events))
	for _, e := range events {
		list = append(list, apiEvent(e))
	}
	return list, nil
}

func (s *Server) GetEvent(ctx context.Context, request GetEventRequestObject) (GetEventResponseObject, error) {
	_, found, err := s.membership(ctx, request.OrganisationId)
	if err != nil {
		return nil, err
	}
	if !found {
		return GetEvent404JSONResponse{notFound()}, nil
	}
	event, err := s.queries().GetEvent(ctx, db.GetEventParams{OrganisationID: request.OrganisationId, ID: request.EventId})
	if isNoRows(err) {
		return GetEvent404JSONResponse{notFound()}, nil
	}
	if err != nil {
		return nil, err
	}
	detail, err := s.eventDetail(ctx, event)
	if err != nil {
		return nil, err
	}
	return GetEvent200JSONResponse(detail), nil
}

func (s *Server) CreateEvent(ctx context.Context, request CreateEventRequestObject) (CreateEventResponseObject, error) {
	m, found, err := s.membership(ctx, request.OrganisationId)
	if err != nil {
		return nil, err
	}
	if !found {
		return CreateEvent404JSONResponse{notFound()}, nil
	}
	if !canEdit(m.Role) {
		return CreateEvent403JSONResponse{forbidden()}, nil
	}
	in, fields, err := s.eventInput(ctx, m.Organisation.ID, *request.Body)
	if err != nil {
		return nil, err
	}
	if len(fields) > 0 {
		return CreateEvent422JSONResponse{invalid(fields)}, nil
	}
	// A new slug is tried when one is taken, which is very unlikely.
	var event db.Event
	id, err := uuid.NewV7()
	if err != nil {
		return nil, err
	}
	for attempt := 0; ; attempt++ {
		event, err = s.queries().CreateEvent(ctx, db.CreateEventParams{
			ID: id, TicketKeySeed: s.TicketKeys.NewSeed(id),
			OrganisationID: m.Organisation.ID, VenueID: in.VenueId, Slug: newSlug(in.Name), Name: in.Name, Description: *in.Description,
			StartsAt: in.StartsAt, EndsAt: in.EndsAt, TimeZone: in.TimeZone, Currency: in.Currency, TaxRatePpm: int32(*in.TaxRatePpm),
			AdmitPerMinute: int32Ptr(in.AdmitPerMinute),
		})
		if !isUniqueViolation(err) || attempt == 2 {
			break
		}
	}
	if err != nil {
		return nil, err
	}
	return CreateEvent201JSONResponse(withTicketTypes(apiEvent(event), nil, nil)), nil
}

func (s *Server) UpdateEvent(ctx context.Context, request UpdateEventRequestObject) (UpdateEventResponseObject, error) {
	m, found, err := s.membership(ctx, request.OrganisationId)
	if err != nil {
		return nil, err
	}
	if !found {
		return UpdateEvent404JSONResponse{notFound()}, nil
	}
	if !canEdit(m.Role) {
		return UpdateEvent403JSONResponse{forbidden()}, nil
	}
	in, fields, err := s.eventInput(ctx, m.Organisation.ID, *request.Body)
	if err != nil {
		return nil, err
	}
	if len(fields) > 0 {
		return UpdateEvent422JSONResponse{invalid(fields)}, nil
	}
	current, err := s.queries().GetEvent(ctx, db.GetEventParams{OrganisationID: m.Organisation.ID, ID: request.EventId})
	if isNoRows(err) {
		return UpdateEvent404JSONResponse{notFound()}, nil
	}
	if err != nil {
		return nil, err
	}
	if current.VenueID != in.VenueId {
		seated, err := s.queries().EventHasSections(ctx, current.ID)
		if err != nil {
			return nil, err
		}
		if seated {
			return UpdateEvent422JSONResponse{invalid(map[string]string{"venue_id": "has_seats"})}, nil
		}
	}
	event, err := s.queries().UpdateEvent(ctx, db.UpdateEventParams{
		OrganisationID: m.Organisation.ID, ID: request.EventId, VenueID: in.VenueId, Name: in.Name, Description: *in.Description,
		StartsAt: in.StartsAt, EndsAt: in.EndsAt, TimeZone: in.TimeZone, Currency: in.Currency, TaxRatePpm: int32(*in.TaxRatePpm),
		AdmitPerMinute: int32Ptr(in.AdmitPerMinute),
	})
	if isNoRows(err) {
		return UpdateEvent404JSONResponse{notFound()}, nil
	}
	if err != nil {
		return nil, err
	}
	detail, err := s.eventDetail(ctx, event)
	if err != nil {
		return nil, err
	}
	return UpdateEvent200JSONResponse(detail), nil
}

func (s *Server) DeleteEvent(ctx context.Context, request DeleteEventRequestObject) (DeleteEventResponseObject, error) {
	m, found, err := s.membership(ctx, request.OrganisationId)
	if err != nil {
		return nil, err
	}
	if !found {
		return DeleteEvent404JSONResponse{notFound()}, nil
	}
	if !canEdit(m.Role) {
		return DeleteEvent403JSONResponse{forbidden()}, nil
	}
	deleted, err := s.queries().DeleteDraftEvent(ctx, db.DeleteDraftEventParams{OrganisationID: m.Organisation.ID, ID: request.EventId})
	if err != nil {
		return nil, err
	}
	if deleted == 1 {
		return DeleteEvent204Response{}, nil
	}
	// Nothing deleted: the event is published, or not there.
	if _, err := s.queries().GetEvent(ctx, db.GetEventParams{OrganisationID: m.Organisation.ID, ID: request.EventId}); isNoRows(err) {
		return DeleteEvent404JSONResponse{notFound()}, nil
	} else if err != nil {
		return nil, err
	}
	return DeleteEvent409JSONResponse{Code: "published", Message: "A published event can't be deleted."}, nil
}

func (s *Server) PublishEvent(ctx context.Context, request PublishEventRequestObject) (PublishEventResponseObject, error) {
	m, found, err := s.membership(ctx, request.OrganisationId)
	if err != nil {
		return nil, err
	}
	if !found {
		return PublishEvent404JSONResponse{notFound()}, nil
	}
	if !canEdit(m.Role) {
		return PublishEvent403JSONResponse{forbidden()}, nil
	}
	q := s.queries()
	event, err := q.GetEvent(ctx, db.GetEventParams{OrganisationID: m.Organisation.ID, ID: request.EventId})
	if isNoRows(err) {
		return PublishEvent404JSONResponse{notFound()}, nil
	}
	if err != nil {
		return nil, err
	}
	if event.PublishedAt == nil {
		ticketTypes, err := q.ListTicketTypes(ctx, event.ID)
		if err != nil {
			return nil, err
		}
		fields := map[string]string{}
		if len(ticketTypes) == 0 {
			fields["ticket_types"] = "required"
		}
		if !event.StartsAt.After(time.Now()) {
			fields["starts_at"] = "in_past"
		}
		if len(fields) > 0 {
			return PublishEvent422JSONResponse{invalid(fields)}, nil
		}
		if event, err = q.PublishEvent(ctx, db.PublishEventParams{OrganisationID: m.Organisation.ID, ID: event.ID}); err != nil {
			return nil, err
		}
	}
	detail, err := s.eventDetail(ctx, event)
	if err != nil {
		return nil, err
	}
	return PublishEvent200JSONResponse(detail), nil
}

// eventInput trims and checks an event, including that the venue is the organisation's.
func (s *Server) eventInput(ctx context.Context, organisationID uuid.UUID, in EventInput) (EventInput, map[string]string, error) {
	description := ""
	if in.Description != nil {
		description = strings.TrimSpace(*in.Description)
	}
	in.Name = strings.TrimSpace(in.Name)
	in.Description = &description
	in.TimeZone = strings.TrimSpace(in.TimeZone)
	in.Currency = strings.TrimSpace(in.Currency)
	in.StartsAt = in.StartsAt.UTC().Truncate(time.Second)
	in.EndsAt = in.EndsAt.UTC().Truncate(time.Second)

	fields := map[string]string{}
	checkLine(fields, "name", in.Name, 150, true)
	checkText(fields, "description", description, 10_000, false)
	if in.StartsAt.IsZero() {
		fields["starts_at"] = "required"
	}
	switch {
	case !in.EndsAt.After(in.StartsAt):
		fields["ends_at"] = "before_start"
	case in.EndsAt.Sub(in.StartsAt) > maxEventLength:
		fields["ends_at"] = "too_long"
	}
	if !validTimeZone(in.TimeZone) {
		fields["time_zone"] = "invalid"
	}
	if !validCurrency(in.Currency) {
		fields["currency"] = "invalid"
	}
	if in.TaxRatePpm == nil {
		none := 0
		in.TaxRatePpm = &none
	}
	if *in.TaxRatePpm < 0 || *in.TaxRatePpm > maxTaxRatePpm {
		fields["tax_rate_ppm"] = "out_of_range"
	}
	if in.AdmitPerMinute != nil && (*in.AdmitPerMinute < 1 || *in.AdmitPerMinute > 100_000) {
		fields["admit_per_minute"] = "out_of_range"
	}
	if _, err := s.queries().GetVenue(ctx, db.GetVenueParams{OrganisationID: organisationID, ID: in.VenueId}); isNoRows(err) {
		fields["venue_id"] = "not_found"
	} else if err != nil {
		return in, nil, err
	}
	return in, fields, nil
}

func (s *Server) eventDetail(ctx context.Context, event db.Event) (EventDetail, error) {
	ticketTypes, err := s.queries().ListTicketTypes(ctx, event.ID)
	if err != nil {
		return EventDetail{}, err
	}
	sections, err := s.queries().ListEventTicketTypeSections(ctx, event.ID)
	if err != nil {
		return EventDetail{}, err
	}
	sectionIDs := map[uuid.UUID][]uuid.UUID{}
	for _, r := range sections {
		sectionIDs[r.TicketTypeID] = append(sectionIDs[r.TicketTypeID], r.SectionID)
	}
	return withTicketTypes(apiEvent(event), ticketTypes, sectionIDs), nil
}

func withTicketTypes(e Event, ticketTypes []db.TicketType, sectionIDs map[uuid.UUID][]uuid.UUID) EventDetail {
	detail := EventDetail{
		Id: e.Id, Slug: e.Slug, Status: e.Status, VenueId: e.VenueId, Name: e.Name, Description: e.Description,
		StartsAt: e.StartsAt, EndsAt: e.EndsAt, TimeZone: e.TimeZone, Currency: e.Currency, TaxRatePpm: e.TaxRatePpm,
		AdmitPerMinute: e.AdmitPerMinute, TicketTypes: make([]TicketType, 0, len(ticketTypes)),
	}
	for _, t := range ticketTypes {
		detail.TicketTypes = append(detail.TicketTypes, apiTicketType(t, sectionIDs[t.ID]))
	}
	return detail
}

func apiEvent(e db.Event) Event {
	status := Draft
	if e.PublishedAt != nil {
		status = Published
	}
	return Event{
		Id: e.ID, Slug: e.Slug, Status: status, VenueId: e.VenueID, Name: e.Name, Description: e.Description,
		StartsAt: e.StartsAt, EndsAt: e.EndsAt, TimeZone: e.TimeZone, Currency: e.Currency, TaxRatePpm: int(e.TaxRatePpm),
		AdmitPerMinute: intPtr(e.AdmitPerMinute),
	}
}

// Ticket types

func (s *Server) CreateTicketType(ctx context.Context, request CreateTicketTypeRequestObject) (CreateTicketTypeResponseObject, error) {
	event, status, err := s.editableEvent(ctx, request.OrganisationId, request.EventId)
	if err != nil {
		return nil, err
	}
	switch status {
	case eventNotFound:
		return CreateTicketType404JSONResponse{notFound()}, nil
	case eventForbidden:
		return CreateTicketType403JSONResponse{forbidden()}, nil
	}
	in, fields := ticketTypeInput(*request.Body, event)
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	sections, err := ticketTypeSections(ctx, q, event, in, fields)
	if err != nil {
		return nil, err
	}
	if len(fields) > 0 {
		return CreateTicketType422JSONResponse{invalid(fields)}, nil
	}
	ticketType, err := q.CreateTicketType(ctx, db.CreateTicketTypeParams{
		EventID: event.ID, Name: in.Name, Description: *in.Description, PriceMinor: in.PriceMinor,
		Quantity: int32(in.Quantity), MaxPerOrder: int32(in.MaxPerOrder), SalesStart: in.SalesStart, SalesEnd: in.SalesEnd,
		MaxPerBuyer: int32Ptr(in.MaxPerBuyer),
	})
	if err != nil {
		return nil, err
	}
	if err := q.SetTicketTypeSections(ctx, db.SetTicketTypeSectionsParams{TicketTypeID: ticketType.ID, SectionIds: sections}); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return CreateTicketType201JSONResponse(apiTicketType(ticketType, sections)), nil
}

func (s *Server) UpdateTicketType(ctx context.Context, request UpdateTicketTypeRequestObject) (UpdateTicketTypeResponseObject, error) {
	event, status, err := s.editableEvent(ctx, request.OrganisationId, request.EventId)
	if err != nil {
		return nil, err
	}
	switch status {
	case eventNotFound:
		return UpdateTicketType404JSONResponse{notFound()}, nil
	case eventForbidden:
		return UpdateTicketType403JSONResponse{forbidden()}, nil
	}
	in, fields := ticketTypeInput(*request.Body, event)
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	sections, err := ticketTypeSections(ctx, q, event, in, fields)
	if err != nil {
		return nil, err
	}
	if len(fields) > 0 {
		return UpdateTicketType422JSONResponse{invalid(fields)}, nil
	}
	ticketType, err := q.UpdateTicketType(ctx, db.UpdateTicketTypeParams{
		EventID: event.ID, ID: request.TicketTypeId, Name: in.Name, Description: *in.Description, PriceMinor: in.PriceMinor,
		Quantity: int32(in.Quantity), MaxPerOrder: int32(in.MaxPerOrder), SalesStart: in.SalesStart, SalesEnd: in.SalesEnd,
		MaxPerBuyer: int32Ptr(in.MaxPerBuyer),
	})
	if isNoRows(err) {
		return UpdateTicketType404JSONResponse{notFound()}, nil
	}
	if err != nil {
		return nil, err
	}
	// The ticket type's row is locked now, so no order can be made for it until this commits.
	before, err := typeSections(ctx, q, event.ID)
	if err != nil {
		return nil, err
	}
	if !sameSections(before[ticketType.ID], sections) {
		hasOrders, err := q.TicketTypeHasOrders(ctx, ticketType.ID)
		if err != nil {
			return nil, err
		}
		if hasOrders {
			return UpdateTicketType422JSONResponse{invalid(map[string]string{"section_ids": "has_orders"})}, nil
		}
		if err := q.ClearTicketTypeSections(ctx, ticketType.ID); err != nil {
			return nil, err
		}
		if err := q.SetTicketTypeSections(ctx, db.SetTicketTypeSectionsParams{TicketTypeID: ticketType.ID, SectionIds: sections}); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return UpdateTicketType200JSONResponse(apiTicketType(ticketType, sections)), nil
}

func (s *Server) DeleteTicketType(ctx context.Context, request DeleteTicketTypeRequestObject) (DeleteTicketTypeResponseObject, error) {
	event, status, err := s.editableEvent(ctx, request.OrganisationId, request.EventId)
	if err != nil {
		return nil, err
	}
	switch status {
	case eventNotFound:
		return DeleteTicketType404JSONResponse{notFound()}, nil
	case eventForbidden:
		return DeleteTicketType403JSONResponse{forbidden()}, nil
	}
	deleted, err := s.queries().DeleteTicketType(ctx, db.DeleteTicketTypeParams{EventID: event.ID, ID: request.TicketTypeId})
	if isForeignKeyViolation(err) {
		return DeleteTicketType409JSONResponse{Code: "has_orders", Message: "Orders include this ticket type."}, nil
	}
	if err != nil {
		return nil, err
	}
	if deleted == 0 {
		return DeleteTicketType404JSONResponse{notFound()}, nil
	}
	return DeleteTicketType204Response{}, nil
}

type eventAccess int

const (
	eventEditable eventAccess = iota
	eventNotFound
	eventForbidden
)

// editableEvent finds the organisation's event and whether the signed-in person may change it.
func (s *Server) editableEvent(ctx context.Context, organisationID, eventID uuid.UUID) (db.Event, eventAccess, error) {
	m, found, err := s.membership(ctx, organisationID)
	if err != nil || !found {
		return db.Event{}, eventNotFound, err
	}
	event, err := s.queries().GetEvent(ctx, db.GetEventParams{OrganisationID: organisationID, ID: eventID})
	if isNoRows(err) {
		return event, eventNotFound, nil
	}
	if err != nil {
		return event, 0, err
	}
	if !canEdit(m.Role) {
		return event, eventForbidden, nil
	}
	return event, eventEditable, nil
}

func ticketTypeInput(in TicketTypeInput, event db.Event) (TicketTypeInput, map[string]string) {
	description := ""
	if in.Description != nil {
		description = strings.TrimSpace(*in.Description)
	}
	in.Name = strings.TrimSpace(in.Name)
	in.Description = &description
	for _, t := range []**time.Time{&in.SalesStart, &in.SalesEnd} {
		if *t != nil {
			v := (*t).UTC().Truncate(time.Second)
			*t = &v
		}
	}

	fields := map[string]string{}
	checkLine(fields, "name", in.Name, 100, true)
	checkText(fields, "description", description, 1_000, false)
	if in.PriceMinor < 0 || in.PriceMinor > 1_000_000_000 {
		fields["price_minor"] = "out_of_range"
	}
	if in.Quantity < 1 || in.Quantity > 1_000_000 {
		fields["quantity"] = "out_of_range"
	}
	if in.MaxPerOrder < 1 || in.MaxPerOrder > 100 {
		fields["max_per_order"] = "out_of_range"
	}
	if in.MaxPerBuyer != nil && (*in.MaxPerBuyer < 1 || *in.MaxPerBuyer > 1_000) {
		fields["max_per_buyer"] = "out_of_range"
	}
	if in.SalesStart != nil && !in.SalesStart.Before(event.EndsAt) {
		fields["sales_start"] = "after_event"
	}
	switch {
	case in.SalesEnd == nil:
	case in.SalesEnd.After(event.EndsAt):
		fields["sales_end"] = "after_event"
	case in.SalesStart != nil && !in.SalesEnd.After(*in.SalesStart):
		fields["sales_end"] = "before_start"
	}
	return in, fields
}

func apiTicketType(t db.TicketType, sectionIDs []uuid.UUID) TicketType {
	return TicketType{
		Id: t.ID, Name: t.Name, Description: t.Description, PriceMinor: t.PriceMinor,
		Quantity: int(t.Quantity), MaxPerOrder: int(t.MaxPerOrder), MaxPerBuyer: intPtr(t.MaxPerBuyer), SalesStart: t.SalesStart, SalesEnd: t.SalesEnd,
		SectionIds: orEmpty(sectionIDs),
	}
}

// ticketTypeSections checks the sections a ticket type is to sell seats in: the event venue's, each once.
func ticketTypeSections(ctx context.Context, q *db.Queries, event db.Event, in TicketTypeInput, fields map[string]string) ([]uuid.UUID, error) {
	if in.SectionIds == nil {
		return []uuid.UUID{}, nil
	}
	ids := *in.SectionIds
	seen := map[uuid.UUID]bool{}
	for _, id := range ids {
		if seen[id] {
			fields["section_ids"] = "invalid"
			return ids, nil
		}
		seen[id] = true
	}
	if len(ids) == 0 {
		return ids, nil
	}
	n, err := q.CountVenueSections(ctx, db.CountVenueSectionsParams{VenueID: event.VenueID, Ids: ids})
	if err != nil {
		return nil, err
	}
	if n != int64(len(ids)) {
		fields["section_ids"] = "invalid"
	}
	return ids, nil
}

// Public

func (s *Server) ListPublicEvents(ctx context.Context, request ListPublicEventsRequestObject) (ListPublicEventsResponseObject, error) {
	language := ""
	if request.Params.Language != nil {
		language = string(*request.Params.Language)
	}
	rows, err := s.queries().ListUpcomingPublishedEvents(ctx, language)
	if err != nil {
		return nil, err
	}
	out := make(ListPublicEvents200JSONResponse, 0, len(rows))
	for _, row := range rows {
		e, v := row.Event, row.Venue
		out = append(out, PublicEventSummary{
			Slug: e.Slug, Name: row.Name, StartsAt: e.StartsAt, EndsAt: e.EndsAt, TimeZone: e.TimeZone, Currency: e.Currency,
			OrganisationName: row.OrganisationName, PriceFromMinor: row.PriceFromMinor,
			Venue: PublicVenue{Name: v.Name, Address: v.Address, City: v.City, Country: v.Country},
		})
	}
	return out, nil
}

func (s *Server) GetPublicEvent(ctx context.Context, request GetPublicEventRequestObject) (GetPublicEventResponseObject, error) {
	event, _, err := s.publicEvent(ctx, request.Slug, request.Params.Language)
	if isNoRows(err) {
		return GetPublicEvent404JSONResponse{notFound()}, nil
	}
	if err != nil {
		return nil, err
	}
	return GetPublicEvent200JSONResponse(event), nil
}

// publicEvent is what a published event's page shows, and the event's ID; pgx.ErrNoRows when
// there is none.
func (s *Server) publicEvent(ctx context.Context, slug string, language *Locale) (PublicEvent, uuid.UUID, error) {
	q := s.queries()
	row, err := q.GetPublishedEvent(ctx, slug)
	if err != nil {
		return PublicEvent{}, uuid.Nil, err
	}
	if err := inLanguage(ctx, q, &row.Event, language); err != nil {
		return PublicEvent{}, uuid.Nil, err
	}
	ticketTypes, err := q.ListTicketTypes(ctx, row.Event.ID)
	if err != nil {
		return PublicEvent{}, uuid.Nil, err
	}
	taken, err := takenByType(ctx, q, row.Event.ID)
	if err != nil {
		return PublicEvent{}, uuid.Nil, err
	}
	sections, err := typeSections(ctx, q, row.Event.ID)
	if err != nil {
		return PublicEvent{}, uuid.Nil, err
	}
	seated := map[uuid.UUID]bool{}
	for id := range sections {
		seated[id] = true
	}
	e, v, now := row.Event, row.Venue, time.Now()
	out := PublicEvent{
		Slug: e.Slug, Name: e.Name, Description: e.Description, StartsAt: e.StartsAt, EndsAt: e.EndsAt,
		TimeZone: e.TimeZone, Currency: e.Currency, OrganisationName: row.OrganisationName,
		TaxRatePpm: int(e.TaxRatePpm), TaxIncluded: !taxAdded(v.Country), WaitingRoom: e.AdmitPerMinute != nil,
		Venue:       PublicVenue{Name: v.Name, Address: v.Address, City: v.City, Country: v.Country},
		TicketTypes: make([]PublicTicketType, 0, len(ticketTypes)),
	}
	for _, t := range ticketTypes {
		status := salesStatus(t, e, now)
		if status == OnSale && taken[t.ID] >= int64(t.Quantity) {
			status = SoldOut
		}
		out.TicketTypes = append(out.TicketTypes, PublicTicketType{
			Id: t.ID, Name: t.Name, Description: t.Description, PriceMinor: t.PriceMinor, MaxPerOrder: int(t.MaxPerOrder), MaxPerBuyer: intPtr(t.MaxPerBuyer),
			SalesStart: t.SalesStart, SalesEnd: t.SalesEnd, SalesStatus: status, Seated: seated[t.ID],
		})
	}
	return out, e.ID, nil
}

// salesStatus says whether a ticket type is on sale at now. Sales end with the event at the latest.
func salesStatus(t db.TicketType, e db.Event, now time.Time) SalesStatus {
	switch {
	case t.SalesStart != nil && now.Before(*t.SalesStart):
		return NotStarted
	case t.SalesEnd != nil && !now.Before(*t.SalesEnd), !now.Before(e.EndsAt):
		return Ended
	}
	return OnSale
}

// Checks

// checkLine is checkText for one line of text: control characters such as line breaks are refused.
func checkLine(fields map[string]string, field, value string, max int, required bool) {
	checkText(fields, field, value, max, required)
	if _, set := fields[field]; !set && strings.IndexFunc(value, unicode.IsControl) >= 0 {
		fields[field] = "invalid"
	}
}

var upperLetters = regexp.MustCompile(`^[A-Z]+$`)

// validCountry accepts ISO 3166-1 alpha-2 codes of countries, such as DE.
func validCountry(code string) bool {
	if len(code) != 2 || !upperLetters.MatchString(code) {
		return false
	}
	region, err := language.ParseRegion(code)
	return err == nil && region.IsCountry()
}

// validCurrency accepts ISO 4217 codes of currencies in use, such as EUR.
func validCurrency(code string) bool {
	if len(code) != 3 || !upperLetters.MatchString(code) {
		return false
	}
	_, err := currency.ParseISO(code)
	return err == nil
}

// validTimeZone accepts IANA time zone names, such as Europe/Berlin or UTC.
func validTimeZone(name string) bool {
	if name == "" || name == "Local" {
		return false
	}
	_, err := time.LoadLocation(name)
	return err == nil
}

var slugJunk = regexp.MustCompile(`[^a-z0-9]+`)

// newSlug makes a public address from an event's name, such as "summer-jazz-night-k3x9p2ma":
// accents dropped, at most 60 characters of the name, and 8 random ones so names can repeat.
func newSlug(name string) string {
	var plain strings.Builder
	for _, r := range norm.NFKD.String(strings.ToLower(name)) {
		switch {
		case unicode.Is(unicode.Mn, r):
		case r == 'ß':
			plain.WriteString("ss")
		default:
			plain.WriteRune(r)
		}
	}
	base := strings.Trim(slugJunk.ReplaceAllString(plain.String(), "-"), "-")
	if len(base) > 60 {
		base = strings.TrimRight(base[:60], "-")
	}
	if base == "" {
		base = "event"
	}
	return base + "-" + strings.ToLower(rand.Text()[:8])
}

func isUniqueViolation(err error) bool {
	pgErr, ok := errors.AsType[*pgconn.PgError](err)
	return ok && pgErr.Code == "23505"
}

func isForeignKeyViolation(err error) bool {
	pgErr, ok := errors.AsType[*pgconn.PgError](err)
	return ok && pgErr.Code == "23503"
}

// int32Ptr and intPtr convert an optional number between the API and the database.
func int32Ptr(n *int) *int32 {
	if n == nil {
		return nil
	}
	v := int32(*n)
	return &v
}

func intPtr(n *int32) *int {
	if n == nil {
		return nil
	}
	v := int(*n)
	return &v
}
