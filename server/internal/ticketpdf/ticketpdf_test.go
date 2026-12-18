package ticketpdf

import (
	"regexp"
	"strings"
	"testing"

	"github.com/signintech/gopdf"
)

func TestOnePagePerTicket(t *testing.T) {
	b, err := Render(Doc{Event: "Summer Jazz", When: "Sat, Jul 1", Venue: "Harbour Hall, Kai 1, Hamburg", Buyer: "Jörg Müller", Order: "1A2B3C4D",
		Tickets: []Ticket{{"Standing", "code-1", nil}, {"Standing", "code-2", nil}, {"Balcony", "code-3", &Seat{"Balcony", "C", "12", "wheelchair"}}}})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(string(b), "%PDF-") {
		t.Fatalf("not a PDF: %q", b[:8])
	}
	if pages := len(regexp.MustCompile(`/Type /Page\b[^s]`).FindAll(b, -1)); pages != 3 {
		t.Fatalf("%d pages, want 3", pages)
	}
}

func TestSeatsAreWrittenInTheBuyersLanguage(t *testing.T) {
	for _, c := range []struct {
		w    words
		seat Seat
		want string
	}{
		{english, Seat{"Stalls", "C", "12", "standard"}, "Stalls · Row C, Seat 12"},
		{english, Seat{"Stalls", "H", "1", "wheelchair"}, "Stalls · Row H, Seat 1 · Wheelchair space"},
		{german, Seat{"Parkett", "C", "12", "companion"}, "Parkett · Reihe C, Platz 12 · Begleitplatz"},
	} {
		if got := c.w.seatText(c.seat); got != c.want {
			t.Errorf("seatText(%v) = %q, want %q", c.seat, got, c.want)
		}
	}
}

func TestNoTicketsNoPDF(t *testing.T) {
	if _, err := Render(Doc{Event: "Summer Jazz"}); err == nil {
		t.Fatal("rendered a PDF without tickets")
	}
}

func TestWrapBreaksAtSpaces(t *testing.T) {
	pdf := &gopdf.GoPdf{}
	pdf.Start(gopdf.Config{PageSize: *gopdf.PageSizeA4})
	if err := pdf.AddTTFFontData("display", spaceGroteskBold); err != nil {
		t.Fatal(err)
	}
	lines, err := wrap(pdf, "display", 28, "Night Market & Jazz – Sommerausgabe im Kulturwerk Süd", 300)
	if err != nil {
		t.Fatal(err)
	}
	words := map[string]bool{}
	for _, w := range strings.Fields("Night Market & Jazz – Sommerausgabe im Kulturwerk Süd") {
		words[w] = true
	}
	for _, l := range lines {
		for _, w := range strings.Fields(l) {
			if !words[w] {
				t.Fatalf("word split: %q in %q", w, lines)
			}
		}
	}
	if strings.Join(lines, " ") != "Night Market & Jazz – Sommerausgabe im Kulturwerk Süd" || len(lines) < 2 {
		t.Fatalf("lines = %q", lines)
	}

	// A word too long for any line is the only thing split.
	long := strings.Repeat("W", 40)
	lines, err = wrap(pdf, "display", 28, "Hi "+long, 300)
	if err != nil {
		t.Fatal(err)
	}
	if lines[0] != "Hi" || strings.Join(lines[1:], "") != long || len(lines) < 3 {
		t.Fatalf("lines = %q", lines)
	}
}
