package httpapi

// Tax on tickets. Organisers set a rate per event; where the venue is decides whether ticket
// prices include it, as in most countries, or it is added at checkout, as buyers in the US and
// Canada expect.

// maxTaxRatePpm is 50 %, in millionths.
const maxTaxRatePpm = 500_000

// taxAdded reports whether tax is added at checkout for a venue in country, rather than included
// in the ticket prices.
func taxAdded(country string) bool {
	return country == "US" || country == "CA"
}

// taxOn is the tax in amount, rounded half up: the part of it that is tax when the price includes
// it, or what comes on top when it is added.
func taxOn(amount int64, ratePpm int32, included bool) int64 {
	rate := int64(ratePpm)
	if included {
		return (2*amount*rate + 1_000_000 + rate) / (2 * (1_000_000 + rate))
	}
	return (2*amount*rate + 1_000_000) / 2_000_000
}
