package httpapi

import (
	"context"
	"net/http"
	netmail "net/mail"
	"strings"
	"time"
	"unicode/utf8"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/abdullahrather/doorline/server/internal/auth"
	"github.com/abdullahrather/doorline/server/internal/db"
	"github.com/abdullahrather/doorline/server/internal/mail"
)

const (
	sessionLifetime      = 30 * 24 * time.Hour
	verifyLinkLifetime   = 24 * time.Hour
	resetLinkLifetime    = time.Hour
	purposeVerifyEmail   = "verify_email"
	purposeResetPassword = "reset_password"
)

// publicOperations need no token; every other operation does.
var publicOperations = map[string]bool{
	"GetHealth":            true,
	"GetFeatures":          true,
	"SignUp":               true,
	"VerifyEmail":          true,
	"ResendVerification":   true,
	"LogIn":                true,
	"ForgotPassword":       true,
	"ResetPassword":        true,
	"ListPublicEvents":     true,
	"GetPublicEvent":       true,
	"GetPublicSeats":       true,
	"CreateOrder":          true,
	"CreateQueueChallenge": true,
	"JoinQueue":            true,
	"GetQueuePlace":        true,
	"GetOrder":             true,
	"StartPayment":         true,
	"TransferOrderTicket":  true,
	"GetHeldTicket":        true,
	"TransferHeldTicket":   true,
}

// A hash to check passwords against when the email address has no account, so a wrong
// address takes as long to answer as a wrong password.
var dummyHash, _ = auth.HashPassword("no account has this password")

// authenticate lets public operations through and needs a valid bearer token for the rest.
func (s *Server) authenticate(next StrictHandlerFunc, operationID string) StrictHandlerFunc {
	if publicOperations[operationID] {
		return next
	}
	return func(ctx context.Context, w http.ResponseWriter, r *http.Request, request any) (any, error) {
		token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		if !ok || token == "" {
			writeError(w, http.StatusUnauthorized, "unauthenticated", "Sign in first.", nil)
			return nil, nil
		}
		hash := auth.HashToken(token)
		row, err := s.queries().GetSessionUser(ctx, hash)
		if isNoRows(err) {
			writeError(w, http.StatusUnauthorized, "unauthenticated", "The token is unknown or expired.", nil)
			return nil, nil
		}
		if err != nil {
			return nil, err
		}
		ctx = context.WithValue(ctx, userKey, row.User)
		ctx = context.WithValue(ctx, tokenHashKey, hash)
		return next(ctx, w, r, request)
	}
}

func currentUser(ctx context.Context) db.User {
	user, _ := ctx.Value(userKey).(db.User)
	return user
}

func (s *Server) SignUp(ctx context.Context, request SignUpRequestObject) (SignUpResponseObject, error) {
	in := request.Body
	email := normaliseEmail(in.Email)
	name := strings.TrimSpace(in.Name)
	fields := map[string]string{}
	if !validEmail(email) {
		fields["email"] = "invalid"
	}
	checkPassword(in.Password, fields)
	if n := utf8.RuneCountInString(name); n == 0 {
		fields["name"] = "required"
	} else if n > 100 {
		fields["name"] = "too_long"
	}
	if !in.Locale.Valid() {
		fields["locale"] = "invalid"
	}
	if len(fields) > 0 {
		return SignUp422JSONResponse{invalid(fields)}, nil
	}
	if allowed, err := s.mayTryAccount(ctx); err != nil {
		return nil, err
	} else if !allowed {
		return SignUp429JSONResponse{tooMany()}, nil
	}

	hash, err := auth.HashPassword(in.Password)
	if err != nil {
		return nil, err
	}
	q := s.queries()
	user, err := q.CreateUser(ctx, db.CreateUserParams{Email: email, Name: name, PasswordHash: hash, Locale: string(in.Locale)})
	if isNoRows(err) {
		// The address has an account: tell its owner, and answer as if it were new.
		existing, err := q.GetUserByEmail(ctx, email)
		if err != nil {
			return nil, err
		}
		if s.mayEmail(ctx, email) {
			s.send(ctx, accountExistsEmail(existing, s.WebURL))
		}
		return SignUp202Response{}, nil
	}
	if err != nil {
		return nil, err
	}
	s.mayEmail(ctx, email) // the first email of a new address counts towards its limit
	if err := s.sendVerification(ctx, user); err != nil {
		return nil, err
	}
	return SignUp202Response{}, nil
}

func (s *Server) VerifyEmail(ctx context.Context, request VerifyEmailRequestObject) (VerifyEmailResponseObject, error) {
	// Using the link and confirming the address go together, so a failure keeps the link valid.
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	userID, err := q.UseEmailToken(ctx, db.UseEmailTokenParams{TokenHash: auth.HashToken(request.Body.Token), Purpose: purposeVerifyEmail})
	if isNoRows(err) {
		return VerifyEmail400JSONResponse{badToken()}, nil
	}
	if err != nil {
		return nil, err
	}
	if err := q.MarkEmailVerified(ctx, userID); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return VerifyEmail204Response{}, nil
}

func (s *Server) ResendVerification(ctx context.Context, request ResendVerificationRequestObject) (ResendVerificationResponseObject, error) {
	email := normaliseEmail(request.Body.Email)
	if !validEmail(email) {
		return ResendVerification422JSONResponse{invalid(map[string]string{"email": "invalid"})}, nil
	}
	if allowed, err := s.mayTryAccount(ctx); err != nil {
		return nil, err
	} else if !allowed {
		return ResendVerification429JSONResponse{tooMany()}, nil
	}
	if !s.mayEmail(ctx, email) {
		return ResendVerification429JSONResponse{tooMany()}, nil
	}
	user, err := s.queries().GetUserByEmail(ctx, email)
	if isNoRows(err) || (err == nil && user.EmailVerifiedAt != nil) {
		return ResendVerification202Response{}, nil
	}
	if err != nil {
		return nil, err
	}
	if err := s.sendVerification(ctx, user); err != nil {
		return nil, err
	}
	return ResendVerification202Response{}, nil
}

func (s *Server) LogIn(ctx context.Context, request LogInRequestObject) (LogInResponseObject, error) {
	in := request.Body
	email := normaliseEmail(in.Email)
	fields := map[string]string{}
	if email == "" {
		fields["email"] = "required"
	}
	if in.Password == "" {
		fields["password"] = "required"
	}
	if len(fields) > 0 {
		return LogIn422JSONResponse{invalid(fields)}, nil
	}
	if allowed, err := s.mayTryAccount(ctx); err != nil {
		return nil, err
	} else if !allowed {
		return LogIn429JSONResponse{tooMany()}, nil
	}
	allowed, err := s.LoginLimit.Allow(ctx, "login:"+email+":"+clientIP(ctx))
	if err != nil {
		return nil, err
	}
	if !allowed {
		return LogIn429JSONResponse{tooMany()}, nil
	}

	user, err := s.queries().GetUserByEmail(ctx, email)
	if err != nil && !isNoRows(err) {
		return nil, err
	}
	hash := user.PasswordHash
	if isNoRows(err) {
		hash = dummyHash
	}
	match, checkErr := auth.CheckPassword(hash, in.Password)
	if checkErr != nil {
		return nil, checkErr
	}
	if isNoRows(err) || !match {
		return LogIn401JSONResponse{Code: "invalid_credentials", Message: "The email address or password is wrong."}, nil
	}
	if user.EmailVerifiedAt == nil {
		return LogIn403JSONResponse{Code: "email_not_verified", Message: "Confirm the email address first, with the link we sent."}, nil
	}

	token, tokenHash, err := auth.NewToken()
	if err != nil {
		return nil, err
	}
	device := ""
	if in.DeviceName != nil {
		device = truncate(strings.TrimSpace(*in.DeviceName), 100)
	}
	expires := time.Now().Add(sessionLifetime).UTC().Truncate(time.Second)
	if err := s.queries().CreateSession(ctx, db.CreateSessionParams{TokenHash: tokenHash, UserID: user.ID, DeviceName: device, ExpiresAt: expires}); err != nil {
		return nil, err
	}
	return LogIn200JSONResponse{Token: token, ExpiresAt: expires, User: apiUser(user)}, nil
}

func (s *Server) LogOut(ctx context.Context, _ LogOutRequestObject) (LogOutResponseObject, error) {
	hash, _ := ctx.Value(tokenHashKey).([]byte)
	if err := s.queries().DeleteSession(ctx, hash); err != nil {
		return nil, err
	}
	return LogOut204Response{}, nil
}

func (s *Server) ForgotPassword(ctx context.Context, request ForgotPasswordRequestObject) (ForgotPasswordResponseObject, error) {
	email := normaliseEmail(request.Body.Email)
	if !validEmail(email) {
		return ForgotPassword422JSONResponse{invalid(map[string]string{"email": "invalid"})}, nil
	}
	if allowed, err := s.mayTryAccount(ctx); err != nil {
		return nil, err
	} else if !allowed {
		return ForgotPassword429JSONResponse{tooMany()}, nil
	}
	if !s.mayEmail(ctx, email) {
		return ForgotPassword429JSONResponse{tooMany()}, nil
	}
	q := s.queries()
	user, err := q.GetUserByEmail(ctx, email)
	if isNoRows(err) {
		return ForgotPassword202Response{}, nil
	}
	if err != nil {
		return nil, err
	}
	token, err := s.newEmailToken(ctx, user, purposeResetPassword, resetLinkLifetime)
	if err != nil {
		return nil, err
	}
	s.send(ctx, resetPasswordEmail(user, s.WebURL, token))
	return ForgotPassword202Response{}, nil
}

func (s *Server) ResetPassword(ctx context.Context, request ResetPasswordRequestObject) (ResetPasswordResponseObject, error) {
	in := request.Body
	fields := map[string]string{}
	checkPassword(in.Password, fields)
	if len(fields) > 0 {
		return ResetPassword422JSONResponse{invalid(fields)}, nil
	}
	if allowed, err := s.mayTryAccount(ctx); err != nil {
		return nil, err
	} else if !allowed {
		return ResetPassword429JSONResponse{tooMany()}, nil
	}
	hash, err := auth.HashPassword(in.Password)
	if err != nil {
		return nil, err
	}

	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(tx)
	userID, err := q.UseEmailToken(ctx, db.UseEmailTokenParams{TokenHash: auth.HashToken(in.Token), Purpose: purposeResetPassword})
	if isNoRows(err) {
		return ResetPassword400JSONResponse{badToken()}, nil
	}
	if err != nil {
		return nil, err
	}
	// The link came by email, so the address is confirmed too; every device signs in again.
	for _, step := range []func() error{
		func() error { return q.UpdatePassword(ctx, db.UpdatePasswordParams{ID: userID, PasswordHash: hash}) },
		func() error { return q.MarkEmailVerified(ctx, userID) },
		func() error { return q.DeleteUserSessions(ctx, userID) },
	} {
		if err := step(); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return ResetPassword204Response{}, nil
}

func (s *Server) GetMe(ctx context.Context, _ GetMeRequestObject) (GetMeResponseObject, error) {
	return GetMe200JSONResponse(apiUser(currentUser(ctx))), nil
}

// sendVerification replaces any earlier confirmation link with a new one and emails it.
func (s *Server) sendVerification(ctx context.Context, user db.User) error {
	token, err := s.newEmailToken(ctx, user, purposeVerifyEmail, verifyLinkLifetime)
	if err != nil {
		return err
	}
	s.send(ctx, verifyEmail(user, s.WebURL, token))
	return nil
}

// newEmailToken makes a link token for user, after cancelling earlier ones for the same purpose.
func (s *Server) newEmailToken(ctx context.Context, user db.User, purpose string, lifetime time.Duration) (string, error) {
	q := s.queries()
	if err := q.InvalidateEmailTokens(ctx, db.InvalidateEmailTokensParams{UserID: user.ID, Purpose: purpose}); err != nil {
		return "", err
	}
	token, hash, err := auth.NewToken()
	if err != nil {
		return "", err
	}
	err = q.CreateEmailToken(ctx, db.CreateEmailTokenParams{TokenHash: hash, UserID: user.ID, Purpose: purpose, ExpiresAt: time.Now().Add(lifetime)})
	return token, err
}

// mayTryAccount counts a try at signing up, signing in or asking for an account email from the
// caller's network address, whichever account it names; false once there have been too many. It
// stops one password being tried on many accounts, and floods of password hashing and emails.
func (s *Server) mayTryAccount(ctx context.Context) (bool, error) {
	return s.AccountLimit.Allow(ctx, "account:"+clientIP(ctx))
}

// mayEmail counts an email asked for to address; false once there have been too many.
func (s *Server) mayEmail(ctx context.Context, address string) bool {
	allowed, err := s.EmailLimit.Allow(ctx, "email:"+address)
	if err != nil {
		s.Log.Error("email rate limit unavailable", "err", err)
		return false
	}
	return allowed
}

// send emails m. A failure is logged, not shown: the answer must not depend on it.
// send sends m in the background, so an answer never waits for the mail server: waiting
// would make answers for addresses with an account slower, which gives them away.
func (s *Server) send(ctx context.Context, m mail.Message) {
	if m.To == "" {
		return // their details are erased
	}
	ctx = context.WithoutCancel(ctx)
	s.mailing.Go(func() {
		if err := s.Mail.Send(ctx, m); err != nil {
			s.Log.Error("email not sent", "subject", m.Subject, "err", err)
		}
	})
}

// WaitForMail returns once the emails being sent are done.
func (s *Server) WaitForMail() { s.mailing.Wait() }

func apiUser(u db.User) User {
	return User{
		Id:            u.ID,
		Email:         openapi_types.Email(u.Email),
		Name:          u.Name,
		Locale:        Locale(u.Locale),
		EmailVerified: u.EmailVerifiedAt != nil,
	}
}

func normaliseEmail(email string) string { return strings.ToLower(strings.TrimSpace(email)) }

func validEmail(email string) bool {
	parsed, err := netmail.ParseAddress(email)
	return err == nil && parsed.Address == email && len(email) <= 254 && strings.Contains(email[strings.LastIndex(email, "@"):], ".")
}

func checkPassword(password string, fields map[string]string) {
	switch n := utf8.RuneCountInString(password); {
	case n < 10:
		fields["password"] = "too_short"
	case n > 128:
		fields["password"] = "too_long"
	}
}

func truncate(s string, max int) string {
	if utf8.RuneCountInString(s) <= max {
		return s
	}
	return string([]rune(s)[:max])
}

func invalid(fields map[string]string) InvalidJSONResponse {
	return InvalidJSONResponse{Code: "invalid", Message: "Some fields are missing or not valid.", Fields: &fields}
}

func badToken() BadTokenJSONResponse {
	return BadTokenJSONResponse{Code: "invalid_token", Message: "This link is unknown, used or expired."}
}

func tooMany() TooManyJSONResponse {
	return TooManyJSONResponse{Code: "rate_limited", Message: "Too many attempts. Try again later."}
}
