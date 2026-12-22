package httpapi

import (
	"context"
	"fmt"
	"time"

	"github.com/abdullahrather/doorline/server/internal/auth"
	"github.com/abdullahrather/doorline/server/internal/db"
	"github.com/abdullahrather/doorline/server/internal/mail"
)

func (s *Server) ExportMyData(ctx context.Context, _ ExportMyDataRequestObject) (ExportMyDataResponseObject, error) {
	user, q := currentUser(ctx), s.queries()
	sessions, err := q.ListUserSessions(ctx, user.ID)
	if err != nil {
		return nil, err
	}
	organisations, err := q.ListUserOrganisations(ctx, user.ID)
	if err != nil {
		return nil, err
	}
	invitations, err := q.ListInvitationsTo(ctx, user.Email)
	if err != nil {
		return nil, err
	}
	orders, err := q.ListBuyerOrders(ctx, user.Email)
	if err != nil {
		return nil, err
	}
	held, err := q.ListPersonTickets(ctx, user.Email)
	if err != nil {
		return nil, err
	}

	var out PersonalData
	out.Account.Email, out.Account.Name, out.Account.Locale, out.Account.CreatedAt = user.Email, user.Name, Locale(user.Locale), user.CreatedAt
	out.Sessions = resize(out.Sessions, len(sessions))
	for i, r := range sessions {
		out.Sessions[i].Device, out.Sessions[i].SignedInAt, out.Sessions[i].ExpiresAt = r.DeviceName, r.CreatedAt, r.ExpiresAt
	}
	out.Organisations = resize(out.Organisations, len(organisations))
	for i, r := range organisations {
		out.Organisations[i].Name, out.Organisations[i].Role = r.Organisation.Name, Role(r.Role)
	}
	out.Invitations = resize(out.Invitations, len(invitations))
	for i, r := range invitations {
		out.Invitations[i].Organisation, out.Invitations[i].Role, out.Invitations[i].SentAt = r.Organisation, Role(r.Role), r.CreatedAt
	}
	out.Orders = resize(out.Orders, len(orders))
	for i, r := range orders {
		o, to := r.Order, &out.Orders[i]
		to.Id, to.Event, to.Name, to.Email, to.Status, to.Items = o.ID, r.EventName, o.Name, o.Email, orderStatus(o, time.Now()), r.Items
		to.Currency, to.TotalMinor, to.RefundedMinor, to.CreatedAt = o.Currency, o.TotalMinor, o.RefundedMinor, o.CreatedAt
	}
	out.Tickets = resize(out.Tickets, len(held))
	for i, r := range held {
		t, to := r.Ticket, &out.Tickets[i]
		to.Id, to.OrderId, to.Event, to.Type, to.Status, to.CheckedInAt = t.ID, t.OrderID, r.EventName, r.TicketTypeName, PersonalDataTicketsStatus(t.Status), r.CheckedInAt
		if t.HolderEmail != nil && *t.HolderEmail != user.Email {
			to.SentTo = t.HolderEmail
		}
	}
	return ExportMyData200JSONResponse(out), nil
}

// resize makes a slice of n for a field whose element type has no name.
func resize[T any](_ []T, n int) []T { return make([]T, n) }

func (s *Server) DeleteMyAccount(ctx context.Context, request DeleteMyAccountRequestObject) (DeleteMyAccountResponseObject, error) {
	user := currentUser(ctx)
	// Someone at a signed-in browser may not know the password, and mustn't get to guess it.
	allowed, err := s.LoginLimit.Allow(ctx, "delete:"+user.ID.String())
	if err != nil {
		return nil, err
	}
	if !allowed {
		return DeleteMyAccount429JSONResponse{tooMany()}, nil
	}
	match, err := auth.CheckPassword(user.PasswordHash, request.Body.Password)
	if err != nil {
		return nil, err
	}
	if !match {
		return DeleteMyAccount422JSONResponse{invalid(map[string]string{"password": "wrong"})}, nil
	}

	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	refusal, err := leaveOrganisations(ctx, q, user)
	if err != nil {
		return nil, err
	}
	if refusal != nil {
		return DeleteMyAccount409JSONResponse(*refusal), nil
	}
	for _, step := range []func() error{
		func() error { return q.DeleteInvitationsTo(ctx, user.Email) },
		func() error { return q.MarkOrdersToErase(ctx, user.Email) },
		func() error { return q.MarkTicketsToErase(ctx, &user.Email) },
		func() error { return q.DeleteUser(ctx, user.ID) },
		func() error { _, err := q.EraseOrderDetails(ctx); return err },
		func() error { _, err := q.EraseTicketHolders(ctx); return err },
	} {
		if err := step(); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	s.send(ctx, accountDeletedEmail(user))
	return DeleteMyAccount204Response{}, nil
}

// leaveOrganisations settles what becomes of the organisations user is in before their account
// goes, or says why one can't do without them.
func leaveOrganisations(ctx context.Context, q *db.Queries, user db.User) (*Error, error) {
	organisations, err := q.ListUserOrganisations(ctx, user.ID)
	if err != nil {
		return nil, err
	}
	for _, r := range organisations {
		id := r.Organisation.ID
		members, err := q.LockMemberships(ctx, id)
		if err != nil {
			return nil, err
		}
		if len(members) > 1 {
			otherOwner := false
			for _, m := range members {
				otherOwner = otherOwner || (m.Role == roleOwner && m.UserID != user.ID)
			}
			if !otherOwner {
				return &Error{Code: "last_owner", Message: r.Organisation.Name + " has other members and needs an owner."}, nil
			}
			continue
		}
		orders, err := q.OrganisationOrders(ctx, id)
		if err != nil {
			return nil, err
		}
		switch {
		case orders.Upcoming:
			return &Error{Code: "upcoming_events", Message: r.Organisation.Name + " has orders for events that haven't ended."}, nil
		case !orders.AnyOrders:
			err = q.DeleteOrganisation(ctx, id)
		default:
			// Its orders stay for the books, with nobody to run its events or join it.
			if err = q.UnpublishUpcomingEvents(ctx, id); err == nil {
				err = q.DeleteOrganisationInvitations(ctx, id)
			}
		}
		if err != nil {
			return nil, err
		}
	}
	return nil, nil
}

func accountDeletedEmail(user db.User) mail.Message {
	if user.Locale == "de" {
		return mail.Message{To: user.Email, Subject: "Ihr Doorline-Konto ist gelöscht", Body: fmt.Sprintf(
			"Hallo %s,\n\nIhr Doorline-Konto ist gelöscht.\n\nTickets für kommende Veranstaltungen gelten weiter: Sie finden sie über die Links in Ihren E-Mails. Nach der Veranstaltung löschen wir auch dort Ihren Namen und Ihre E-Mail-Adresse.\n\nDoorline", user.Name)}
	}
	return mail.Message{To: user.Email, Subject: "Your Doorline account is deleted", Body: fmt.Sprintf(
		"Hi %s,\n\nYour Doorline account is deleted.\n\nTickets for events to come stay valid: you find them through the links in your emails. After the event, we erase your name and email address there too.\n\nDoorline", user.Name)}
}

// CleanUpEvery deletes what is no longer needed at once and then every interval, until ctx ends.
func (s *Server) CleanUpEvery(ctx context.Context, interval time.Duration) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		s.CleanUp(ctx)
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

// CleanUp erases the details people asked to be erased, once their events have ended, and deletes
// expired sessions and links, invitations and unpaid orders 30 days past their end.
func (s *Server) CleanUp(ctx context.Context) {
	q := s.queries()
	for _, job := range []struct {
		what string
		run  func(context.Context) (int64, error)
	}{
		{"buyers erased", q.EraseOrderDetails},
		{"ticket holders erased", q.EraseTicketHolders},
		{"sessions", q.DeleteExpiredSessions},
		{"email links", q.DeleteExpiredEmailTokens},
		{"invitations", q.DeleteOldInvitations},
		{"unpaid orders", q.DeleteUnpaidOrders},
		{"buyers of unpaid orders erased", q.EraseUnpaidOrderDetails},
	} {
		n, err := job.run(ctx)
		if err != nil && ctx.Err() == nil {
			s.Log.Error("clean-up failed", "what", job.what, "err", err)
		} else if n > 0 {
			s.Log.Info("cleaned up", "what", job.what, "rows", n)
		}
	}
}
