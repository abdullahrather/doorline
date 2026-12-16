package httpapi

import (
	"context"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/abdullahrather/doorline/server/internal/auth"
	"github.com/abdullahrather/doorline/server/internal/db"
)

const (
	invitationLifetime = 7 * 24 * time.Hour
	roleOwner          = "owner"
	roleManager        = "manager"
)

// membership is the signed-in person's organisation and role; found is false when they aren't a member.
func (s *Server) membership(ctx context.Context, organisationID uuid.UUID) (m db.GetMembershipRow, found bool, err error) {
	m, err = s.queries().GetMembership(ctx, db.GetMembershipParams{OrganisationID: organisationID, UserID: currentUser(ctx).ID})
	if isNoRows(err) {
		return m, false, nil
	}
	return m, err == nil, err
}

// canEdit reports whether role may change venues, events and ticket types.
func canEdit(role string) bool { return role == roleOwner || role == roleManager }

func (s *Server) ListOrganisations(ctx context.Context, _ ListOrganisationsRequestObject) (ListOrganisationsResponseObject, error) {
	rows, err := s.queries().ListUserOrganisations(ctx, currentUser(ctx).ID)
	if err != nil {
		return nil, err
	}
	list := make(ListOrganisations200JSONResponse, 0, len(rows))
	for _, row := range rows {
		list = append(list, apiOrganisation(row.Organisation, row.Role))
	}
	return list, nil
}

func (s *Server) CreateOrganisation(ctx context.Context, request CreateOrganisationRequestObject) (CreateOrganisationResponseObject, error) {
	name := strings.TrimSpace(request.Body.Name)
	fields := map[string]string{}
	checkLine(fields, "name", name, 100, true)
	if len(fields) > 0 {
		return CreateOrganisation422JSONResponse{invalid(fields)}, nil
	}
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	organisation, err := q.CreateOrganisation(ctx, name)
	if err != nil {
		return nil, err
	}
	if err := q.AddMember(ctx, db.AddMemberParams{OrganisationID: organisation.ID, UserID: currentUser(ctx).ID, Role: roleOwner}); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return CreateOrganisation201JSONResponse(apiOrganisation(organisation, roleOwner)), nil
}

func (s *Server) GetOrganisation(ctx context.Context, request GetOrganisationRequestObject) (GetOrganisationResponseObject, error) {
	m, found, err := s.membership(ctx, request.OrganisationId)
	if err != nil {
		return nil, err
	}
	if !found {
		return GetOrganisation404JSONResponse{notFound()}, nil
	}
	return GetOrganisation200JSONResponse(apiOrganisation(m.Organisation, m.Role)), nil
}

func (s *Server) RenameOrganisation(ctx context.Context, request RenameOrganisationRequestObject) (RenameOrganisationResponseObject, error) {
	m, found, err := s.membership(ctx, request.OrganisationId)
	if err != nil {
		return nil, err
	}
	if !found {
		return RenameOrganisation404JSONResponse{notFound()}, nil
	}
	if m.Role != roleOwner {
		return RenameOrganisation403JSONResponse{forbidden()}, nil
	}
	name := strings.TrimSpace(request.Body.Name)
	fields := map[string]string{}
	checkLine(fields, "name", name, 100, true)
	if len(fields) > 0 {
		return RenameOrganisation422JSONResponse{invalid(fields)}, nil
	}
	organisation, err := s.queries().RenameOrganisation(ctx, db.RenameOrganisationParams{ID: m.Organisation.ID, Name: name})
	if err != nil {
		return nil, err
	}
	return RenameOrganisation200JSONResponse(apiOrganisation(organisation, m.Role)), nil
}

func (s *Server) ListMembers(ctx context.Context, request ListMembersRequestObject) (ListMembersResponseObject, error) {
	_, found, err := s.membership(ctx, request.OrganisationId)
	if err != nil {
		return nil, err
	}
	if !found {
		return ListMembers404JSONResponse{notFound()}, nil
	}
	q := s.queries()
	members, err := q.ListMembers(ctx, request.OrganisationId)
	if err != nil {
		return nil, err
	}
	invitations, err := q.ListPendingInvitations(ctx, request.OrganisationId)
	if err != nil {
		return nil, err
	}
	out := ListMembers200JSONResponse{Members: make([]Member, 0, len(members)), Invitations: make([]PendingInvitation, 0, len(invitations))}
	for _, m := range members {
		out.Members = append(out.Members, Member{UserId: m.ID, Name: m.Name, Email: openapi_types.Email(m.Email), Role: Role(m.Role)})
	}
	for _, i := range invitations {
		out.Invitations = append(out.Invitations, PendingInvitation{Email: openapi_types.Email(i.Email), Role: Role(i.Role), ExpiresAt: i.ExpiresAt})
	}
	return out, nil
}

func (s *Server) SetMemberRole(ctx context.Context, request SetMemberRoleRequestObject) (SetMemberRoleResponseObject, error) {
	m, found, err := s.membership(ctx, request.OrganisationId)
	if err != nil {
		return nil, err
	}
	if !found {
		return SetMemberRole404JSONResponse{notFound()}, nil
	}
	if m.Role != roleOwner {
		return SetMemberRole403JSONResponse{forbidden()}, nil
	}
	role := request.Body.Role
	if !role.Valid() {
		return SetMemberRole422JSONResponse{invalid(map[string]string{"role": "invalid"})}, nil
	}
	result, err := s.changeMembership(ctx, request.OrganisationId, request.UserId, string(role))
	if err != nil {
		return nil, err
	}
	switch result {
	case membershipNotFound:
		return SetMemberRole404JSONResponse{notFound()}, nil
	case membershipLastOwner:
		return SetMemberRole409JSONResponse{lastOwner()}, nil
	}
	return SetMemberRole204Response{}, nil
}

func (s *Server) RemoveMember(ctx context.Context, request RemoveMemberRequestObject) (RemoveMemberResponseObject, error) {
	m, found, err := s.membership(ctx, request.OrganisationId)
	if err != nil {
		return nil, err
	}
	if !found {
		return RemoveMember404JSONResponse{notFound()}, nil
	}
	if m.Role != roleOwner && request.UserId != currentUser(ctx).ID {
		return RemoveMember403JSONResponse{forbidden()}, nil
	}
	result, err := s.changeMembership(ctx, request.OrganisationId, request.UserId, "")
	if err != nil {
		return nil, err
	}
	switch result {
	case membershipNotFound:
		return RemoveMember404JSONResponse{notFound()}, nil
	case membershipLastOwner:
		return RemoveMember409JSONResponse{lastOwner()}, nil
	}
	return RemoveMember204Response{}, nil
}

type membershipChange int

const (
	membershipChanged membershipChange = iota
	membershipNotFound
	membershipLastOwner
)

// changeMembership gives userID the role, or removes them when role is empty, unless that
// would leave the organisation without an owner.
func (s *Server) changeMembership(ctx context.Context, organisationID, userID uuid.UUID, role string) (membershipChange, error) {
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	rows, err := q.LockMemberships(ctx, organisationID)
	if err != nil {
		return 0, err
	}
	owners, targetRole := 0, ""
	for _, row := range rows {
		if row.Role == roleOwner {
			owners++
		}
		if row.UserID == userID {
			targetRole = row.Role
		}
	}
	if targetRole == "" {
		return membershipNotFound, nil
	}
	if targetRole == roleOwner && role != roleOwner && owners == 1 {
		return membershipLastOwner, nil
	}
	if role == "" {
		_, err = q.RemoveMember(ctx, db.RemoveMemberParams{OrganisationID: organisationID, UserID: userID})
	} else {
		_, err = q.SetMemberRole(ctx, db.SetMemberRoleParams{OrganisationID: organisationID, UserID: userID, Role: role})
	}
	if err != nil {
		return 0, err
	}
	return membershipChanged, tx.Commit(ctx)
}

func (s *Server) InviteMember(ctx context.Context, request InviteMemberRequestObject) (InviteMemberResponseObject, error) {
	m, found, err := s.membership(ctx, request.OrganisationId)
	if err != nil {
		return nil, err
	}
	if !found {
		return InviteMember404JSONResponse{notFound()}, nil
	}
	if m.Role != roleOwner {
		return InviteMember403JSONResponse{forbidden()}, nil
	}
	email := normaliseEmail(request.Body.Email)
	fields := map[string]string{}
	if !validEmail(email) {
		fields["email"] = "invalid"
	}
	if !request.Body.Role.Valid() {
		fields["role"] = "invalid"
	}
	if len(fields) > 0 {
		return InviteMember422JSONResponse{invalid(fields)}, nil
	}
	q := s.queries()
	member, err := q.IsMemberByEmail(ctx, db.IsMemberByEmailParams{OrganisationID: m.Organisation.ID, Email: email})
	if err != nil {
		return nil, err
	}
	if member {
		return InviteMember409JSONResponse{Code: "already_member", Message: "This address belongs to a member already."}, nil
	}
	if !s.mayEmail(ctx, email) {
		return InviteMember429JSONResponse{tooMany()}, nil
	}

	token, hash, err := auth.NewToken()
	if err != nil {
		return nil, err
	}
	inviter := currentUser(ctx)
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	tq := db.New(tx)
	if err := tq.DeletePendingInvitations(ctx, db.DeletePendingInvitationsParams{OrganisationID: m.Organisation.ID, Email: email}); err != nil {
		return nil, err
	}
	if err := tq.CreateInvitation(ctx, db.CreateInvitationParams{
		TokenHash: hash, OrganisationID: m.Organisation.ID, Email: email, Role: string(request.Body.Role),
		InvitedBy: &inviter.ID, ExpiresAt: time.Now().Add(invitationLifetime),
	}); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	// The email is in the invited person's language when they have an account, else the inviter's.
	locale := inviter.Locale
	if existing, err := q.GetUserByEmail(ctx, email); err == nil {
		locale = existing.Locale
	} else if !isNoRows(err) {
		return nil, err
	}
	s.send(ctx, invitationEmail(email, locale, inviter.Name, m.Organisation.Name, s.WebURL, token))
	return InviteMember202Response{}, nil
}

func (s *Server) AcceptInvitation(ctx context.Context, request AcceptInvitationRequestObject) (AcceptInvitationResponseObject, error) {
	user := currentUser(ctx)
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	hash := auth.HashToken(request.Body.Token)
	invitation, err := q.GetPendingInvitation(ctx, hash)
	if isNoRows(err) {
		return AcceptInvitation400JSONResponse{badToken()}, nil
	}
	if err != nil {
		return nil, err
	}
	if invitation.Email != user.Email {
		return AcceptInvitation403JSONResponse{Code: "wrong_account", Message: "This invitation is for another email address."}, nil
	}
	if err := q.AddMember(ctx, db.AddMemberParams{OrganisationID: invitation.OrganisationID, UserID: user.ID, Role: invitation.Role}); err != nil {
		return nil, err
	}
	if err := q.MarkInvitationAccepted(ctx, hash); err != nil {
		return nil, err
	}
	m, err := q.GetMembership(ctx, db.GetMembershipParams{OrganisationID: invitation.OrganisationID, UserID: user.ID})
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return AcceptInvitation200JSONResponse(apiOrganisation(m.Organisation, m.Role)), nil
}

func apiOrganisation(o db.Organisation, role string) Organisation {
	return Organisation{Id: o.ID, Name: o.Name, Role: Role(role)}
}

// checkText notes in fields when value is missing (and required) or longer than max characters.
func checkText(fields map[string]string, field, value string, max int, required bool) {
	switch n := utf8.RuneCountInString(value); {
	case n == 0 && required:
		fields[field] = "required"
	case n > max:
		fields[field] = "too_long"
	}
}

func notFound() NotFoundJSONResponse {
	return NotFoundJSONResponse{Code: "not_found", Message: "Not found."}
}

func forbidden() ForbiddenJSONResponse {
	return ForbiddenJSONResponse{Code: "forbidden", Message: "Your role doesn't allow this."}
}

func lastOwner() LastOwnerJSONResponse {
	return LastOwnerJSONResponse{Code: "last_owner", Message: "The organisation needs at least one owner."}
}
