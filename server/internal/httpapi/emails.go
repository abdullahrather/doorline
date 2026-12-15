package httpapi

import (
	"fmt"
	"net/url"

	"github.com/abdullahrather/doorline/server/internal/db"
	"github.com/abdullahrather/doorline/server/internal/mail"
)

// The account emails, in the person's language. Links open the website in that language too.

func verifyEmail(u db.User, webURL, token string) mail.Message {
	link := webURL + "/" + u.Locale + "/verify-email?token=" + url.QueryEscape(token)
	if u.Locale == "de" {
		return mail.Message{To: u.Email, Subject: "Bestätigen Sie Ihre E-Mail-Adresse", Body: fmt.Sprintf(
			"Hallo %s,\n\nbitte bestätigen Sie Ihre E-Mail-Adresse für Doorline:\n\n%s\n\nDer Link gilt 24 Stunden. Wenn Sie kein Konto angelegt haben, können Sie diese E-Mail ignorieren.\n\nDoorline", u.Name, link)}
	}
	return mail.Message{To: u.Email, Subject: "Confirm your email address", Body: fmt.Sprintf(
		"Hi %s,\n\nplease confirm your email address for Doorline:\n\n%s\n\nThe link works for 24 hours. If you didn't create an account, you can ignore this email.\n\nDoorline", u.Name, link)}
}

func accountExistsEmail(u db.User, webURL string) mail.Message {
	signIn, reset := webURL+"/"+u.Locale+"/sign-in", webURL+"/"+u.Locale+"/forgot-password"
	if u.Locale == "de" {
		return mail.Message{To: u.Email, Subject: "Sie haben bereits ein Doorline-Konto", Body: fmt.Sprintf(
			"Hallo %s,\n\njemand wollte mit dieser E-Mail-Adresse ein Konto anlegen, aber Sie haben schon eins.\n\nAnmelden: %s\nPasswort vergessen: %s\n\nWenn Sie das nicht waren, können Sie diese E-Mail ignorieren.\n\nDoorline", u.Name, signIn, reset)}
	}
	return mail.Message{To: u.Email, Subject: "You already have a Doorline account", Body: fmt.Sprintf(
		"Hi %s,\n\nsomeone tried to create an account with this email address, but you already have one.\n\nSign in: %s\nForgot your password: %s\n\nIf this wasn't you, you can ignore this email.\n\nDoorline", u.Name, signIn, reset)}
}

func resetPasswordEmail(u db.User, webURL, token string) mail.Message {
	link := webURL + "/" + u.Locale + "/reset-password?token=" + url.QueryEscape(token)
	if u.Locale == "de" {
		return mail.Message{To: u.Email, Subject: "Neues Passwort für Doorline", Body: fmt.Sprintf(
			"Hallo %s,\n\nmit diesem Link wählen Sie ein neues Passwort:\n\n%s\n\nDer Link gilt eine Stunde. Danach werden alle Geräte abgemeldet. Wenn Sie kein neues Passwort angefordert haben, können Sie diese E-Mail ignorieren.\n\nDoorline", u.Name, link)}
	}
	return mail.Message{To: u.Email, Subject: "Choose a new Doorline password", Body: fmt.Sprintf(
		"Hi %s,\n\nuse this link to choose a new password:\n\n%s\n\nThe link works for one hour. Afterwards every device is signed out. If you didn't ask for a new password, you can ignore this email.\n\nDoorline", u.Name, link)}
}

func invitationEmail(to, locale, inviter, organisation, webURL, token string) mail.Message {
	link := webURL + "/" + locale + "/invitation?token=" + url.QueryEscape(token)
	if locale == "de" {
		return mail.Message{To: to, Subject: fmt.Sprintf("Einladung zu %s auf Doorline", organisation), Body: fmt.Sprintf(
			"Hallo,\n\n%s lädt Sie ein, bei %s auf Doorline mitzumachen. Mit diesem Link nehmen Sie die Einladung an:\n\n%s\n\nMelden Sie sich mit dieser E-Mail-Adresse an oder legen Sie dafür ein Konto an. Der Link gilt 7 Tage. Wenn Sie die Einladung nicht erwartet haben, können Sie diese E-Mail ignorieren.\n\nDoorline", inviter, organisation, link)}
	}
	return mail.Message{To: to, Subject: fmt.Sprintf("Join %s on Doorline", organisation), Body: fmt.Sprintf(
		"Hi,\n\n%s invited you to join %s on Doorline. Accept the invitation with this link:\n\n%s\n\nSign in with this email address, or create an account for it. The link works for 7 days. If you didn't expect this invitation, you can ignore this email.\n\nDoorline", inviter, organisation, link)}
}
