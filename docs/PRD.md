# PRD: Groww Review Pulse & Fee Clarifier

| Field | Value |
|---|---|
| Product | Groww (same product as Milestone 4, the MF Facts Assistant) |
| Owner | Amulya Bayana |
| Milestone | 5: Review → Internal Pulse → Customer Communication (MCP, approval-gated) |
| Version / date | **v1.1** · 2026-12-24 (v1.0 plus the decisions D1–D6 below) |
| Submission | GitHub link + working prototype link (deadline 25 Dec 2026, 11:59 PM IST) |
| Status | Ready to build |

**v1.1 decisions override v1.0 wherever they conflict.**

## v1.1 decisions

| # | Decision | Replaces / clarifies |
|---|---|---|
| D1 | **Fee and sources.** The fee is **brokerage** (49 mentions, the top specific fee); code still recomputes it from the CSV. The **only place facts come from** is saved text of official pages: `groww.in/pricing` (main), plus the Groww Help page "What fees does Groww charge?" and a SEBI page that states the brokerage ceiling, **if each returns HTTP 200 and contains the word "brokerage"**. If no official second source passes, use `investor.sebi.gov.in` labelled "Reference (regulator), not a fact source" and write the explainer from groww.in/pricing only. | PRD §8.5 (the SEBI and AMFI landing pages have no brokerage text) |
| D2 | **The "confusion" comes from data, not a story.** The LLM summarises what the brokerage reviews say, from the evidence reviews only, and counts how many say *high/expensive* vs. *hidden/unexpected* vs. *unclear*. The counts are shown in the UI. The "0 AMC / no hidden charges" story is not hard-coded. | PRD §8.4 |
| D3 | **Quotes are chosen by ID.** Code builds the eligible review list (12–60 words, no Hinglish markers, no profanity, no names after Mr/Ms/sir/madam, no spelled-out phone numbers). The LLM returns IDs only; code prints the quote text from the CSV (trimmed at a sentence boundary with "…" if over 2 sentences). An ineligible ID is replaced by the eligible review with the most thumbs-up in that theme. | FR1 "replace with the real text" |
| D4 | **The week.** Themes, top 3 and quotes cover the **last 7 days**, defined as the 7 calendar days ending 2026-12-23 (2026-12-17 to 2026-12-23): **123 reviews**, by default; a UI toggle switches to the **full 74-day window** (2026-10-11 to 2026-12-23, 1,374 reviews). The **fee issue is always detected over the full 74 days**. The pulse header names both windows. | "weekly" was undefined |
| D5 | **LLM = Gemini `gemini-3.5-flash-lite`**, key in `x-goog-api-key` header, JSON mode, temperature 0.2. Started on `gemini-3.5-flash` (the Milestone 4 model) but switched to flash-lite after the free-tier daily quota for flash ran out during testing. A provider switch exists for groq, openai, anthropic, mistral. | PRD §9.2 / §10 default of Groq |
| D6 | **MCP backend = local only.** Zapier is blocked on the work laptop. `mcp/backends/zapier.ts` is a stub that throws "not configured". The Approval tab renders the appended doc entry and an email preview (To, Subject, Body, "DRAFT — not sent") and offers downloads of `notes_log.md` and `email_draft.eml`. | FR4 `zapier` backend |

Also added in v1.1: single-use approval tokens with a 15-minute expiry, zod validation and one retry of every LLM response, a result cache, separate API calls per step to stay under 60 s, and tests T1–T12.

## 1. Problem
Groww's product team doesn't have a quick weekly view of what app users are complaining about. Groww's support team keeps answering the same questions about fees from scratch. Thousands of public Play Store reviews hold this signal, but nobody reads them in a structured way.

## 2. Goal and success metrics
Build a working web prototype that turns a reviews CSV into (1) a weekly internal product pulse and (2) a standard customer explanation for the fee users misunderstand most. After a human approves, it adds the output to a doc and creates an email draft through MCP tools.

| # | Success metric | Target |
|---|---|---|
| M1 | Themes produced | 5 or fewer, with the top 3 ranked |
| M2 | Quotes | exactly 3, taken word for word from the CSV (chosen by ID, printed by code) |
| M3 | Fee issue | exactly 1, supported by 3 or more reviews that mention it |
| M4 | Weekly pulse length | 250 words or fewer with all 4 sections |
| M5 | Fee explainer | 6 bullets or fewer, 2 official links, a "Last checked" date, no advice words |
| M6 | Approval gating | 0 MCP actions run before approval; 0 emails sent, ever |
| M7 | Run time | each step under 60 s (steps are separate API calls) |

## 3. Non-goals
Sending email. Real-time Q&A (that's Milestone 4). Investment advice or performance claims. Live or scheduled scraping. Other review sources. Login, multiple users, or history beyond the append-only log. Zapier in this version. Anything not listed here.

## 4. Users
Product manager (weekly pulse). Support lead (reusable fee explainer). Approver (previews the exact tool calls).

## 5. User flow
1. Open the app → dataset summary. 2. Choose the window (last 7 days or full 74 days) and click **Run analysis**. 3. Review Insights, Weekly pulse and Fee explainer. 4. Open **Approval**, see the exact 2 tool calls. 5. **Approve & run** or **Reject**. 6. See the rendered doc entry, the email preview (not sent) and download buttons.

## 6. Functional requirements
Same as v1.0 FR1–FR5 with D1–D6 applied. The API is split into `/api/dataset`, `/api/insights`, `/api/pulse`, `/api/explainer`, `/api/prepare`, `/api/approve`.

## 7. Constraints
Public reviews only, PII masked. Fee facts only from allow-listed official pages. No advice, no return figures. No auto-send; approval for every action. No keys in the repo (a grep runs before each commit). The CSV is a committed snapshot. Tunable values live in `config.json`; keys and the model name in `.env.local`. Public, anonymised review text is Green data.

## 8. Data
Source: Google Play, *Groww Stocks, Mutual Fund, IPO* (`com.nextbillion.groww`). Window **2026-10-11 → 2026-12-23** (74 days). Collected once with `collect_reviews.py` v2 (`MAX_REVIEWS=9000`, via truststore).

| Metric | Value |
|---|---|
| Raw rows | 9,000 |
| After exact duplicates removed | 4,264 (4,736 dropped) |
| Dropped: fewer than 8 words | 2,848 |
| Dropped: non-Latin script | 42 |
| Rows with PII masked | 0 |
| **Clean rows** | **1,374** |
| Rating split 1★…5★ | 536 · 71 · 102 · 133 · 532 (avg 3.04) |

Fee mentions in the clean set: brokerage 49 · hidden/deducted 17 · MTF interest 13 · AMC 6 · DP charge 3 · GST 3 · STT 1 · expense ratio 1 · exit load 0 · stamp duty 0 · any fee or charge 115.

## 9. System design
Next.js 15 on Vercel. Frontend has no logic. Pipeline: prefilter (code) → insights (LLM + code checks) → pulse → explainer (written only from saved official pages) → prepare (pending actions + single-use HMAC token) → approve → MCP client → local backend.

## 10. Environment variables
`LLM_PROVIDER`, `LLM_MODEL`, `GEMINI_API_KEY`, `APPROVAL_SECRET`, `EMAIL_TO` (all required). Optional fallbacks: `GROQ_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `MISTRAL_API_KEY`. Zapier variables are not used in v1.1.

## 11. Acceptance tests
T1 themes · T2 quotes · T3 fee evidence · T4 pulse · T5 explainer · T6 advice-word rewrite · T7 malformed JSON retry · T8 gate (bad, expired, reused token; double approve runs once) · T9 reject vs. approve files · T10 exactly two tools; a mock Zapier client never calls a send tool · T11 each cached step under 60 s · T12 key-leak grep.

## 12. Deliverables
Prototype link, GitHub repo, `docs/weekly_pulse.md/.pdf`, `docs/notes_snippet.md`, `docs/email_draft.txt`, `data/01_reviews/reviews_sample.csv`, `docs/sources.md` (4–6 URLs), README.

## 13. Risks
Gemini overload or quota on the free tier (retry once with back-off; on a quota 429, show the committed saved results with the note "Gemini quota reached — showing saved results"). Vercel read-only disk (write to `/tmp`, offer downloads). A 74-day window instead of 84 (within the 8–12 week brief). About 9% Hinglish kept in analysis but excluded from quotes. Old tokens shared in chat must be rotated.
