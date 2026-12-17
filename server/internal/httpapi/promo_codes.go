package httpapi

import (
	"context"
	"regexp"
	"strings"
	"time"

	"github.com/abdullahrather/doorline/server/internal/db"
)

// Promo codes: organisers make them per event, buyers type them at checkout.

var promoCodePattern = regexp.MustCompile(`^[A-Z0-9-]{3,32}$`)

// normalisePromoCode is a code as stored: trimmed and in upper case.
func normalisePromoCode(code string) string {
	return strings.ToUpper(strings.TrimSpace(code))
}

// discountFor is how much a code takes off subtotal: a percentage rounded down, or an amount, never
// more than the subtotal.
func discountFor(p db.PromoCode, subtotal int64) int64 {
	if p.PercentOff != nil {
		return subtotal * int64(*p.PercentOff) / 100
	}
	return min(*p.AmountOffMinor, subtotal)
}

func (s *Server) ListPromoCodes(ctx context.Context, request ListPromoCodesRequestObject) (ListPromoCodesResponseObject, error) {
	_, found, err := s.membership(ctx, request.OrganisationId)
	if err != nil {
		return nil, err
	}
	if !found {
		return ListPromoCodes404JSONResponse{notFound()}, nil
	}
	q := s.queries()
	event, err := q.GetEvent(ctx, db.GetEventParams{OrganisationID: request.OrganisationId, ID: request.EventId})
	if isNoRows(err) {
		return ListPromoCodes404JSONResponse{notFound()}, nil
	}
	if err != nil {
		return nil, err
	}
	rows, err := q.ListPromoCodes(ctx, event.ID)
	if err != nil {
		return nil, err
	}
	out := make(ListPromoCodes200JSONResponse, 0, len(rows))
	for _, r := range rows {
		out = append(out, promoCodeOut(r.PromoCode, r.Uses))
	}
	return out, nil
}

func (s *Server) CreatePromoCode(ctx context.Context, request CreatePromoCodeRequestObject) (CreatePromoCodeResponseObject, error) {
	event, status, err := s.editableEvent(ctx, request.OrganisationId, request.EventId)
	if err != nil {
		return nil, err
	}
	switch status {
	case eventNotFound:
		return CreatePromoCode404JSONResponse{notFound()}, nil
	case eventForbidden:
		return CreatePromoCode403JSONResponse{forbidden()}, nil
	}
	in := request.Body
	code := normalisePromoCode(in.Code)
	fields := map[string]string{}
	if !promoCodePattern.MatchString(code) {
		fields["code"] = "invalid"
	}
	switch {
	case (in.PercentOff == nil) == (in.AmountOffMinor == nil):
		fields["percent_off"] = "required"
	case in.PercentOff != nil && (*in.PercentOff < 1 || *in.PercentOff > 100):
		fields["percent_off"] = "out_of_range"
	case in.AmountOffMinor != nil && (*in.AmountOffMinor < 1 || *in.AmountOffMinor > 1_000_000_000):
		fields["amount_off_minor"] = "out_of_range"
	}
	if in.MaxUses != nil && (*in.MaxUses < 1 || *in.MaxUses > 1_000_000) {
		fields["max_uses"] = "out_of_range"
	}
	if in.EndsAt != nil && !in.EndsAt.After(time.Now()) {
		fields["ends_at"] = "in_past"
	}
	if len(fields) > 0 {
		return CreatePromoCode422JSONResponse{invalid(fields)}, nil
	}
	params := db.CreatePromoCodeParams{EventID: event.ID, Code: code, AmountOffMinor: in.AmountOffMinor, EndsAt: in.EndsAt}
	if in.PercentOff != nil {
		percent := int32(*in.PercentOff)
		params.PercentOff = &percent
	}
	if in.MaxUses != nil {
		uses := int32(*in.MaxUses)
		params.MaxUses = &uses
	}
	created, err := s.queries().CreatePromoCode(ctx, params)
	if isUniqueViolation(err) {
		return CreatePromoCode422JSONResponse{invalid(map[string]string{"code": "taken"})}, nil
	}
	if err != nil {
		return nil, err
	}
	return CreatePromoCode201JSONResponse(promoCodeOut(created, 0)), nil
}

func (s *Server) EndPromoCode(ctx context.Context, request EndPromoCodeRequestObject) (EndPromoCodeResponseObject, error) {
	event, status, err := s.editableEvent(ctx, request.OrganisationId, request.EventId)
	if err != nil {
		return nil, err
	}
	switch status {
	case eventNotFound:
		return EndPromoCode404JSONResponse{notFound()}, nil
	case eventForbidden:
		return EndPromoCode403JSONResponse{forbidden()}, nil
	}
	q := s.queries()
	ended, err := q.EndPromoCode(ctx, db.EndPromoCodeParams{ID: request.PromoCodeId, EventID: event.ID})
	if isNoRows(err) {
		return EndPromoCode404JSONResponse{notFound()}, nil
	}
	if err != nil {
		return nil, err
	}
	uses, err := q.CountPromoCodeUses(ctx, &ended.ID)
	if err != nil {
		return nil, err
	}
	return EndPromoCode200JSONResponse(promoCodeOut(ended, uses)), nil
}

func promoCodeOut(p db.PromoCode, uses int32) PromoCode {
	out := PromoCode{Id: p.ID, Code: p.Code, AmountOffMinor: p.AmountOffMinor, EndsAt: p.EndsAt, Uses: int(uses), CreatedAt: p.CreatedAt,
		Ended: p.EndsAt != nil && !p.EndsAt.After(time.Now())}
	if p.PercentOff != nil {
		percent := int(*p.PercentOff)
		out.PercentOff = &percent
	}
	if p.MaxUses != nil {
		maxUses := int(*p.MaxUses)
		out.MaxUses = &maxUses
	}
	return out
}
