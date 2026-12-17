package httpapi

import (
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/abdullahrather/doorline/server/internal/db"
	"github.com/abdullahrather/doorline/server/internal/mail"
	"golang.org/x/text/currency"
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

// The order emails, in the buyer's language.

// receiptEmail confirms an order. The link opens the order, where the tickets are.
// receiptEmail confirms an order, with its tickets attached as a PDF when there is one.
func receiptEmail(r db.GetOrderForReceiptRow, items []db.ListOrderItemsRow, webURL, token string, pdf []byte) mail.Message {
	o, de := r.Order, r.Order.Locale == "de"
	link := webURL + "/" + o.Locale + "/orders/" + url.PathEscape(token)
	when := formatWhen(r.EventStartsAt, r.EventTimeZone, de)
	var lines strings.Builder
	for _, item := range items {
		fmt.Fprintf(&lines, "%d × %s  %s\n", item.Quantity, item.Name, formatMoney(item.PriceMinor*int64(item.Quantity), o.Currency, de))
	}
	if o.DiscountMinor > 0 && r.PromoCode != nil {
		label := "Discount"
		if de {
			label = "Rabatt"
		}
		fmt.Fprintf(&lines, "%s (%s)  -%s\n", label, *r.PromoCode, formatMoney(o.DiscountMinor, o.Currency, de))
	}
	if o.TaxRatePpm > 0 {
		fmt.Fprintf(&lines, "%s: %s\n", taxLine(r.VenueCountry, o.TaxRatePpm, o.TaxIncluded, de), formatMoney(o.TaxMinor, o.Currency, de))
	}
	total, number := formatMoney(o.TotalMinor, o.Currency, de), orderNumber(o)
	if de {
		where := "Ihre Bestellung und Ihre Einlasscodes finden Sie hier:"
		if pdf != nil {
			where = "Ihre Tickets hängen als PDF an, ein Ticket pro Seite. Ihre Bestellung und Ihre Einlasscodes finden Sie auch hier:"
		}
		m := mail.Message{To: o.Email, Subject: fmt.Sprintf("Ihre Tickets für %s", r.EventName), Body: fmt.Sprintf(
			"Hallo %s,\n\nIhre Bestellung für %s ist bestätigt.\n\n%s\n%s, %s, %s\n\n%sGesamt: %s\nBestellung %s\n\n%s\n\n%s\n\nGeben Sie den Link nicht weiter: Wer ihn hat, sieht Ihre Tickets.\n\nDoorline",
			o.Name, r.EventName, when, r.VenueName, r.VenueAddress, r.VenueCity, lines.String(), total, number, where, link)}
		return withTickets(m, pdf, number)
	}
	where := "Your order and entry codes are here:"
	if pdf != nil {
		where = "Your tickets are attached as a PDF, one ticket per page. Your order and entry codes are also here:"
	}
	m := mail.Message{To: o.Email, Subject: fmt.Sprintf("Your tickets for %s", r.EventName), Body: fmt.Sprintf(
		"Hi %s,\n\nyour order for %s is confirmed.\n\n%s\n%s, %s, %s\n\n%sTotal: %s\nOrder %s\n\n%s\n\n%s\n\nDon't share the link: anyone who has it can see your tickets.\n\nDoorline",
		o.Name, r.EventName, when, r.VenueName, r.VenueAddress, r.VenueCity, lines.String(), total, number, where, link)}
	return withTickets(m, pdf, number)
}

func withTickets(m mail.Message, pdf []byte, number string) mail.Message {
	if pdf != nil {
		m.Attachments = []mail.Attachment{{Name: "doorline-tickets-" + number + ".pdf", ContentType: "application/pdf", Data: pdf}}
	}
	return m
}

// refundEmail tells a buyer that a payment came after the hold ran out and the tickets had gone,
// so it went back.
func refundEmail(r db.GetOrderForReceiptRow) mail.Message {
	o, de := r.Order, r.Order.Locale == "de"
	total, number := formatMoney(o.TotalMinor, o.Currency, de), orderNumber(o)
	if de {
		return mail.Message{To: o.Email, Subject: fmt.Sprintf("Zahlung für %s zurückerstattet", r.EventName), Body: fmt.Sprintf(
			"Hallo %s,\n\nIhre Zahlung von %s für %s (Bestellung %s) kam erst nach Ablauf der Reservierung an, und die Tickets waren inzwischen vergeben. Wir haben das Geld daher zurückerstattet; je nach Bank ist es in einigen Tagen wieder auf Ihrem Konto.\n\nDoorline",
			o.Name, total, r.EventName, number)}
	}
	return mail.Message{To: o.Email, Subject: fmt.Sprintf("Payment for %s refunded", r.EventName), Body: fmt.Sprintf(
		"Hi %s,\n\nyour payment of %s for %s (order %s) arrived after the hold ran out, and the tickets had gone in the meantime. So the money was sent back; depending on your bank it is back in your account within a few days.\n\nDoorline",
		o.Name, total, r.EventName, number)}
}

// orderNumber is the short form of an order's ID that the website shows too.
func orderNumber(o db.Order) string {
	return strings.ToUpper(o.ID.String()[:8])
}

// formatMoney writes an amount in minor units with its currency code, such as "53.00 EUR", or
// "53,00 EUR" in German.
func formatMoney(minor int64, code string, de bool) string {
	digits := 2
	if unit, err := currency.ParseISO(code); err == nil {
		digits, _ = currency.Standard.Rounding(unit)
	}
	sign := ""
	if minor < 0 {
		sign, minor = "-", -minor
	}
	text := strconv.FormatInt(minor, 10)
	if digits > 0 {
		text = strings.Repeat("0", max(0, digits+1-len(text))) + text
		separator := "."
		if de {
			separator = ","
		}
		text = text[:len(text)-digits] + separator + text[len(text)-digits:]
	}
	return sign + text + " " + code
}

var (
	germanDays   = [...]string{"Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"}
	germanMonths = [...]string{"Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"}
)

// formatWhen writes when an event starts in its own time zone, such as "Saturday 24 April 2027,
// 17:00 CEST", or "Samstag, 24. April 2027, 17:00 Uhr CEST" in German.
func formatWhen(at time.Time, timeZone string, de bool) string {
	if loc, err := time.LoadLocation(timeZone); err == nil {
		at = at.In(loc)
	}
	if de {
		return fmt.Sprintf("%s, %d. %s %d, %s Uhr %s", germanDays[at.Weekday()], at.Day(), germanMonths[at.Month()-1], at.Year(), at.Format("15:04"), at.Format("MST"))
	}
	return at.Format("Monday 2 January 2006, 15:04 MST")
}

// organiserRefundEmail tells a buyer that the organiser sent amount of their payment back. When
// that was the rest of it, the tickets are cancelled.
func organiserRefundEmail(r db.GetOrderForReceiptRow, amount int64) mail.Message {
	o, de := r.Order, r.Order.Locale == "de"
	refunded, number := formatMoney(amount, o.Currency, de), orderNumber(o)
	whole := o.RefundedMinor == o.TotalMinor
	if de {
		after := "Ihre Tickets bleiben gültig."
		if whole {
			after = "Damit ist die ganze Zahlung zurückerstattet und Ihre Tickets sind storniert."
		}
		return mail.Message{To: o.Email, Subject: fmt.Sprintf("Erstattung für %s", r.EventName), Body: fmt.Sprintf(
			"Hallo %s,\n\nder Veranstalter hat Ihnen %s für Ihre Bestellung %s für %s erstattet. %s Je nach Bank ist das Geld in einigen Tagen auf Ihrem Konto.\n\nDoorline",
			o.Name, refunded, number, r.EventName, after)}
	}
	after := "Your tickets stay valid."
	if whole {
		after = "That is all of your payment, so your tickets are cancelled."
	}
	return mail.Message{To: o.Email, Subject: fmt.Sprintf("Refund for %s", r.EventName), Body: fmt.Sprintf(
		"Hi %s,\n\nthe organiser refunded %s of your order %s for %s. %s Depending on your bank, the money is back in your account within a few days.\n\nDoorline",
		o.Name, refunded, number, r.EventName, after)}
}

// taxLine names an order's tax as buyers in the venue's country know it, with its rate, such as
// "Includes VAT 7%", "Sales tax 8.875%" or "Enthält 7 % MwSt.".
func taxLine(country string, ratePpm int32, included, de bool) string {
	rate := strconv.FormatFloat(float64(ratePpm)/10_000, 'f', -1, 64)
	if de {
		rate = strings.ReplaceAll(rate, ".", ",")
		if included {
			return "Enthält " + rate + " % MwSt."
		}
		return "Steuer " + rate + " %"
	}
	name := "VAT"
	switch country {
	case "US":
		name = "Sales tax"
	case "CA":
		name = "Tax"
	case "AU", "NZ", "SG", "IN":
		name = "GST"
	}
	if included {
		return "Includes " + name + " " + rate + "%"
	}
	return name + " " + rate + "%"
}
