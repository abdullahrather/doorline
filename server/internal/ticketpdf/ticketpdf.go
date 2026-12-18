// Package ticketpdf draws an order's tickets as a PDF, one A4 page per ticket, each with its QR code.
package ticketpdf

import (
	_ "embed"
	"errors"
	"fmt"
	"strings"

	"github.com/boombuler/barcode/qr"
	"github.com/signintech/gopdf"
)

// The brand's fonts, under the SIL Open Font License (see the OFL files next to them).
var (
	//go:embed fonts/Inter-Regular.ttf
	interRegular []byte
	//go:embed fonts/Inter-Medium.ttf
	interMedium []byte
	//go:embed fonts/SpaceGrotesk-Bold.ttf
	spaceGroteskBold []byte
)

// Ticket is one admission: its ticket type's name, its signed code, and its seat, if it has one.
type Ticket struct {
	Name, Code string
	Seat       *Seat
}

// Seat is where a seated ticket sits, as printed; Kind is standard, wheelchair or companion.
type Seat struct {
	Section, Row, Number, Kind string
}

// Doc is what the pages say, already formatted in the buyer's language.
type Doc struct {
	German                           bool
	Event, When, Venue, Buyer, Order string
	Tickets                          []Ticket
}

type words struct {
	bookedBy, order, ticketOf, atDoor, footer string
	seat                                      string
	kinds                                     map[string]string
}

var english = words{"Booked by %s", "Order %s", "Ticket %d of %d", "Show this code at the door. Each code lets one person in.", "Doorline · Event tickets & check-in",
	"%s · Row %s, Seat %s", map[string]string{"wheelchair": "Wheelchair space", "companion": "Companion seat"}}
var german = words{"Gebucht von %s", "Bestellung %s", "Ticket %d von %d", "Zeigen Sie diesen Code am Einlass. Jeder Code gilt für eine Person.", "Doorline · Event-Tickets & Einlass",
	"%s · Reihe %s, Platz %s", map[string]string{"wheelchair": "Rollstuhlplatz", "companion": "Begleitplatz"}}

// seatText is a seat as the page prints it, such as "Stalls · Row C, Seat 12 · Wheelchair space".
func (w words) seatText(s Seat) string {
	text := fmt.Sprintf(w.seat, s.Section, s.Row, s.Number)
	if kind, ok := w.kinds[s.Kind]; ok {
		text += " · " + kind
	}
	return text
}

const (
	pageW, pageH = 595.28, 841.89
	margin       = 56.0
	qrSize       = 240.0
)

var (
	night = [3]uint8{0x0B, 0x12, 0x20}
	green = [3]uint8{0x15, 0x80, 0x3D}
	mint  = [3]uint8{0x34, 0xD3, 0x99}
	muted = [3]uint8{0x5B, 0x64, 0x74}
	line  = [3]uint8{0xD5, 0xD9, 0xE0}
)

// Render draws one page per ticket.
func Render(d Doc) ([]byte, error) {
	if len(d.Tickets) == 0 {
		return nil, errors.New("ticketpdf: no tickets")
	}
	w := english
	if d.German {
		w = german
	}
	pdf := &gopdf.GoPdf{}
	pdf.Start(gopdf.Config{PageSize: *gopdf.PageSizeA4})
	pdf.SetInfo(gopdf.PdfInfo{Title: d.Event, Creator: "Doorline"})
	for name, data := range map[string][]byte{"inter": interRegular, "inter-medium": interMedium, "display": spaceGroteskBold} {
		if err := pdf.AddTTFFontData(name, data); err != nil {
			return nil, err
		}
	}
	for i, t := range d.Tickets {
		pdf.AddPage()
		if err := page(pdf, d, w, t, i+1, len(d.Tickets)); err != nil {
			return nil, err
		}
	}
	return pdf.GetBytesPdf(), nil
}

func page(pdf *gopdf.GoPdf, d Doc, w words, t Ticket, n, total int) error {
	width := pageW - 2*margin

	// The band: the brand, then the event's name over as many lines as it needs.
	title, err := wrap(pdf, "display", 28, d.Event, width)
	if err != nil {
		return err
	}
	band := 112 + float64(len(title))*34
	fill(pdf, night)
	pdf.RectFromUpperLeftWithStyle(0, 0, pageW, band, "F")
	fill(pdf, green)
	pdf.RectFromUpperLeftWithStyle(0, band, pageW, 5, "F")
	y := 48.0
	if err := text(pdf, "display", 15, mint, margin, y, "Doorline"); err != nil {
		return err
	}
	y += 40
	for _, l := range title {
		if err := text(pdf, "display", 28, [3]uint8{255, 255, 255}, margin, y, l); err != nil {
			return err
		}
		y += 34
	}

	// What the ticket is for.
	y = band + 40
	type row struct {
		font string
		size float64
		c    [3]uint8
		s    string
		gap  float64
	}
	rows := []row{
		{"inter-medium", 14, night, d.When, 22},
		{"inter", 12, muted, d.Venue, 44},
		{"display", 22, night, t.Name, 30},
	}
	if t.Seat != nil {
		rows = append(rows, row{"display", 18, green, w.seatText(*t.Seat), 30})
	}
	rows = append(rows, row{"inter", 11, muted, fmt.Sprintf(w.bookedBy, d.Buyer) + "  ·  " + fmt.Sprintf(w.order, d.Order), 0})
	for _, row := range rows {
		lines, err := wrap(pdf, row.font, row.size, row.s, width)
		if err != nil {
			return err
		}
		for _, l := range lines {
			if err := text(pdf, row.font, row.size, row.c, margin, y, l); err != nil {
				return err
			}
			y += row.size * 1.4
		}
		y += row.gap - row.size*1.4
	}

	// The tear line, then the code.
	y += 36
	pdf.SetStrokeColor(line[0], line[1], line[2])
	pdf.SetLineWidth(1.2)
	pdf.SetLineType("dashed")
	pdf.Line(margin, y, pageW-margin, y)
	pdf.SetLineType("solid")
	y += 40
	if err := drawQR(pdf, t.Code, (pageW-qrSize)/2, y, qrSize); err != nil {
		return err
	}
	y += qrSize + 22
	if err := centred(pdf, "inter-medium", 12, night, y, fmt.Sprintf(w.ticketOf, n, total)); err != nil {
		return err
	}
	if err := centred(pdf, "inter", 11, muted, y+22, w.atDoor); err != nil {
		return err
	}
	return centred(pdf, "inter", 9, muted, pageH-40, w.footer)
}

// drawQR draws code's dark modules as filled rectangles, one per run in a row, so it stays sharp at
// any zoom. The page around it is white, which gives scanners their quiet zone.
func drawQR(pdf *gopdf.GoPdf, code string, x, y, size float64) error {
	c, err := qr.Encode(code, qr.M, qr.Auto)
	if err != nil {
		return err
	}
	n := c.Bounds().Max.X
	m := size / float64(n)
	fill(pdf, night)
	for row := 0; row < n; row++ {
		for col := 0; col < n; col++ {
			if !dark(c.At(col, row)) {
				continue
			}
			run := 1
			for col+run < n && dark(c.At(col+run, row)) {
				run++
			}
			// A little larger than the modules, so viewers leave no seams between rows.
			pdf.RectFromUpperLeftWithStyle(x+float64(col)*m, y+float64(row)*m, float64(run)*m+0.25, m+0.25, "F")
			col += run
		}
	}
	return nil
}

func dark(c interface{ RGBA() (r, g, b, a uint32) }) bool {
	r, _, _, _ := c.RGBA()
	return r < 0x8000
}

func fill(pdf *gopdf.GoPdf, c [3]uint8) { pdf.SetFillColor(c[0], c[1], c[2]) }

func text(pdf *gopdf.GoPdf, font string, size float64, c [3]uint8, x, y float64, s string) error {
	if err := pdf.SetFont(font, "", size); err != nil {
		return err
	}
	pdf.SetTextColor(c[0], c[1], c[2])
	pdf.SetXY(x, y)
	return pdf.Text(s)
}

func centred(pdf *gopdf.GoPdf, font string, size float64, c [3]uint8, y float64, s string) error {
	if err := pdf.SetFont(font, "", size); err != nil {
		return err
	}
	width, err := pdf.MeasureTextWidth(s)
	if err != nil {
		return err
	}
	return text(pdf, font, size, c, (pageW-width)/2, y, s)
}

// wrap breaks s into lines no wider than width at spaces, splitting only a word too long for a line.
func wrap(pdf *gopdf.GoPdf, font string, size float64, s string, width float64) ([]string, error) {
	if err := pdf.SetFont(font, "", size); err != nil {
		return nil, err
	}
	var lines []string
	current := ""
	for _, word := range strings.Fields(s) {
		next := word
		if current != "" {
			next = current + " " + word
		}
		w, err := pdf.MeasureTextWidth(next)
		if err != nil {
			return nil, err
		}
		if w <= width {
			current = next
			continue
		}
		if current != "" {
			lines = append(lines, current)
		}
		parts, err := pdf.SplitText(word, width)
		if err != nil {
			return nil, err
		}
		lines = append(lines, parts[:len(parts)-1]...)
		current = parts[len(parts)-1]
	}
	if current != "" {
		lines = append(lines, current)
	}
	return lines, nil
}
