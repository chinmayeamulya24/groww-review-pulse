# Sources

Five official or primary sources. Only the first three are used as **fact sources** for the fee explainer (their text is saved in `data/fee_sources/` and the explainer is written only from that text). The last two are context.

| # | URL | Used for | Role |
|---|---|---|---|
| 1 | https://play.google.com/store/apps/details?id=com.nextbillion.groww | The review data (public Play Store reviews of *Groww Stocks, Mutual Fund, IPO*, collected once with `collect_reviews.py`). | Data source |
| 2 | https://groww.in/pricing | **Main fact source** for brokerage: ₹20 or 0.1% per order whichever is lower, UPI Mandate, F&O, MTF, NRI and other rates. Cited as link 1. | Fact source (official, Groww) |
| 3 | https://www.sebi.gov.in/sebi_data/commondocs/ar97983i_h.html | The regulator's statement that exchange bye-laws allow brokerage up to 2.5 per cent of the contract value. Cited as link 2. | Fact source (official, SEBI) |
| 4 | https://groww.in/help/stocks/sx-pricing/what-fees-does-groww-charge--78 | Groww Help: "What fees does Groww charge?" Read as an extra fact source (not one of the two cited links). | Fact source (official, Groww) |
| 5 | https://investor.sebi.gov.in/ | SEBI investor portal. Returns HTTP 200 but contains no text about brokerage, so it is **not** a fact source (decision D1). | Reference only (regulator) |

All pages were fetched on 2026-12-24 and returned HTTP 200. Pages 2–4 contain the word "brokerage" (13, 4 and 3 times). Their saved text and a `manifest.json` with status codes are in `data/fee_sources/`.

AMFI (`amfiindia.com/investor`) was considered for the mutual fund fee cases (exit load, expense ratio), but the fee identified from the reviews is brokerage, so it is not used in this version.
