# Groww Review Pulse & Fee Clarifier

Milestone 5: **Review → Internal Pulse → Customer Communication (MCP, approval-gated).**

**Live prototype:** https://groww-review-pulse-seven.vercel.app
**GitHub:** https://github.com/chinmayeamulya24/groww-review-pulse
**PRD:** [docs/PRD.md](docs/PRD.md) (v1.1)

## What it does

1. Reads **1,374 clean public Play Store reviews** of Groww (2026-10-11 → 2026-12-23, 74 days).
2. Groups them into **up to 5 themes** (top 3 ranked) with 3 word-for-word quotes, and finds **one fee issue** backed by real reviews.
3. Writes a **weekly product pulse** (250 words or fewer) and a **customer fee explainer** (6 bullets or fewer) from official pages only.
4. Shows the exact 2 MCP tool calls. **Nothing is logged or drafted until a human approves, and emails are never sent** (the only mail tool creates a draft).

## The fee issue identified

**Brokerage.** It has **49 mentions** in the clean set, about 3× the next specific fee (MTF interest, 13).

What the reviews say (the model counts them from the evidence reviews, and code verifies each one mentions the fee): users mostly find brokerage **high** (about 20 reviews), a smaller group say it is **hidden or unexpected** (4–6), and a few find it **unclear** (3–4). The PRD's earlier story about "0 AMC / no hidden charges" is not hard-coded; the wording of the confusion comes from the reviews.

Two real quotes (verbatim from the CSV):

- ★1 “don't use this app. this app brokarage charge is so High. …”
- ★4 “good to learn but brokerage is bad for beginers” (spelling as in the review)

## How to run

```bash
npm install
cp .env.example .env.local        # then fill in the values (never commit this file)
npm run dev                       # http://localhost:3000
npm test                          # T1–T14 acceptance tests
npm run seed -- --restart         # rebuild the committed saved results (6 fresh Gemini runs)
```

Environment variables (`.env.local`; commit only `.env.example`):

| Variable | Required | Purpose |
|---|---|---|
| `LLM_PROVIDER` | yes | `gemini` (default). Also supported: `groq`, `openai`, `anthropic`, `mistral`. |
| `LLM_MODEL` | yes | `gemini-3.5-flash-lite` (what the live app uses; see below). |
| `GEMINI_API_KEY` | yes | Key for the chosen provider. Sent in the `x-goog-api-key` header. |
| `APPROVAL_SECRET` | yes | Random string, 32+ characters. Signs the approval token. |
| `EMAIL_TO` | yes | Recipient written into the email draft. Nothing is sent. |
| `GROQ_API_KEY` / `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `MISTRAL_API_KEY` | optional | Only if you switch provider. |

All tunable values (limits, windows, thresholds) are in `config.json`.

**Corporate SSL proxy note.** On a network that re-signs HTTPS traffic, Python and Node can fail with "certificate verify failed". For Python (`collect_reviews.py`), `pip install truststore` and run
`python -c "import truststore, runpy; truststore.inject_into_ssl(); runpy.run_path('collect_reviews.py', run_name='__main__')"`.
For Node scripts, set `NODE_OPTIONS=--use-system-ca`.

To switch the model provider, change `LLM_PROVIDER` and `LLM_MODEL`. To switch the MCP backend, change `mcp.backend` in `config.json` (only `local` is built).

## Where MCP approval happens

In the **Approval tab**, using two API routes:

1. `POST /api/prepare` builds the 2 tool calls and returns a **signed, single-use token** (HMAC-SHA256 of the exact actions plus a random nonce and a 15-minute expiry). **No tool runs here.**
2. `POST /api/approve` verifies the token and then either approves (runs `append_to_doc`, then `create_email_draft`) or rejects (only writes a log line).
   - It returns **403** if the token is wrong, altered, expired or already used, or if the actions were changed after the preview.
   - The token is marked used **before** any tool runs, so a double click cannot run the actions twice.
   - Every decision is appended to `approval_log.jsonl`.

The MCP server (`mcp/server.ts`, built on `@modelcontextprotocol/sdk`) exposes **exactly two tools**: `append_to_doc` and `create_email_draft`. **There is no send tool.** The client refuses any other tool name, even if a server offers one (tested against a mock server that does offer a send tool).

`POST /api/approve` returns the **full content of each tool's output** (the appended doc entry as Markdown; the email's To, Subject, Body, `X-Unsent: 1`, plus the raw `.eml`). The UI renders them and builds the three downloads in the browser from that response.

**See a finished run without approving anything:** open the Approval tab and click **View last committed sample run**. It shows the committed files in [`docs/`](docs/): `notes_snippet.md`, `email_draft.txt`, `email_draft.eml`.

## Architecture

```
app/page.tsx  (5 tabs; no business logic)
  │  GET  /api/dataset     profile + 50-row sample
  │  POST /api/insights    step 1: themes, top 3, quote IDs, fee issue
  │  POST /api/pulse       step 2: <=250 words
  │  POST /api/explainer   step 3: <=6 bullets, 2 links, Last checked
  │  POST /api/prepare     pending actions + single-use HMAC token (no tool runs)
  │  POST /api/approve     verify token -> MCP client -> append_to_doc -> create_email_draft
  │  GET  /api/sample      the committed sample run
  ▼
lib/  prefilter · eligibility · insights · pulse · explainer · feeSources · llm · cache · approval · validate
mcp/  server · tools · client · backends/local (built) · backends/zapier (stub)
prompts/  insights.md · pulse.md · explainer.md   (every prompt is in the repo)
data/01_reviews/reviews_clean.csv   (fixed snapshot, never scraped again)
data/fee_sources/                   (saved text of the official pages)
```

Pipeline: **prefilter** (code scores reviews, flags fee reviews) → **insights** (LLM returns IDs and groups; code drops unknown IDs, recomputes counts, prints quotes from the CSV, enforces 3+ evidence reviews) → **pulse** → **explainer** (written only from saved official text) → **prepare** → **approve**.

Each step is a separate request, so each stays well under 60 seconds.

### Saved results (fast first run)

Each step's result is looked up in this order:

1. **Saved results committed to the repo** (`data/seed/`, 6 files: both windows × insights, pulse, explainer). They were produced by fresh Gemini runs on this CSV and validated against it, then committed. A reviewer's first run reads these and takes about a second per step.
2. **Runtime cache** (`data/cache`, or `/tmp/output/cache` on Vercel).
3. **A fresh Gemini run.**

Every file is named by the same key, `sha256(csv) + window + step + prompt version` (+ the upstream result). If the CSV, a prompt or `prompt_version` in `config.json` changes, the saved results no longer match and the app falls through to a fresh run. Rebuild them with `npm run seed -- --restart`.

**Re-run (ignore cache)** skips both the saved results and the cache and asks Gemini again. The step timings under the controls say where each result came from ("saved result", "cached", "fresh Gemini run").

### When Gemini is busy

If a step gets a rate limit (429), a server error (5xx) or a timeout, the page shows **"Gemini is busy, retrying…"** and runs the step once more. The server also retries the model call once inside the step. If it is still busy after that, the page asks you to try again in a moment. It never shows partial results as if they were complete.

## Decisions (PRD v1.1)

- **Windows (D4).** Themes, the top 3 and quotes cover the **last 7 days**, defined as the 7 calendar days ending 2026-12-23 (2026-12-17 to 2026-12-23): **123 reviews**, by default. A toggle switches to the **full 74-day window** (2026-10-11 to 2026-12-23, 1,374 reviews). The **fee issue is always detected over the full 74 days**, because 7 days has too few fee mentions. The pulse header states both windows.
- **Sources (D1).** Brokerage facts come only from saved text of official pages: `groww.in/pricing` (main, cited link 1) and a SEBI page stating the exchange bye-law ceiling of 2.5% of contract value (cited link 2). The Groww Help page is read as an extra fact source. `investor.sebi.gov.in` has no brokerage text, so it is only a reference and is not cited. See [docs/sources.md](docs/sources.md).
- **Quotes (D3).** The model returns only review IDs. Code prints the text from the CSV, from an eligible list: 12–60 words, no Hinglish markers, no profanity, no names after Mr/Ms/sir/madam, no spelled-out phone numbers. Text longer than two sentences is trimmed at a sentence boundary with “…”.
- **LLM (D5).** Gemini, JSON mode, temperature 0.2, key in a header, zod validation, one retry on malformed JSON, back-off on 429/5xx.

  **The app runs on `gemini-3.5-flash-lite`.** It started on `gemini-3.5-flash` (the Milestone 4 model), but development and testing used up that model's free-tier **daily** quota (Gemini returned HTTP 429 `GenerateRequestsPerDayPerProjectPerModel-FreeTier`, resetting about 19 hours later). `gemini-3.5-flash-lite` has its own quota, so the app was switched to it. It is also faster here (about 2–8 s per step instead of 15–45 s). The committed saved results were built with it. Note: flash-lite rejects the `thinkingConfig` setting, so the app only sends it to non-lite models.
- **MCP backend (D6).** `local` only. `mcp/backends/zapier.ts` is a stub that throws "not configured"; a Zapier backend can be added later without changing the tools or the UI.

## Storage on Vercel (how it works)

Vercel functions run on a read-only filesystem, apart from a temporary `/tmp` folder. The app writes its generated files (`notes_log.md`, `email_draft.eml`, the approval log, the cache) under `/tmp/output` as the MCP side effect. The UI does not read them back: every output the reviewer sees comes from the `/api/approve` response and is downloaded in the browser as a Blob. The committed sample under `docs/` and the saved results under `data/seed/` are read from the deployed bundle.

## Tests

`npm test` runs the acceptance tests **T1–T14 plus T9b** and prints one pass/fail table.

| # | What it checks |
|---|---|
| T1 | 5 or fewer themes, exactly 3 top themes |
| T2 | 3 quotes, each exactly the CSV text of an eligible review, no Hinglish |
| T3 | Fee issue has 3 or more evidence IDs, all in the CSV, all matching the fee regex, and it is the most-mentioned specific fee |
| T4 | Pulse is 250 words or fewer, has all 4 sections, and its header names both windows |
| T5 | Explainer has 6 bullets or fewer, the 2 official links, a "Last checked" line, no advice words |
| T6 | A stubbed model that returns advice words is rewritten once, then the advice bullet is deleted |
| T7 | Malformed JSON is retried once, then succeeds or fails cleanly |
| T8 | Bad, altered, tampered, expired and reused tokens return 403; a simultaneous double approve runs the tools once |
| T9 | Reject writes no files; approve writes both; the email has `X-Unsent: 1` |
| T9b | With an unwritable disk, `/api/approve` still returns the full outputs |
| T10 | The local server lists exactly the two tools; a mock server that offers a send tool is never asked to send |
| T11 | Cold run: every step in both windows is answered from the committed saved results in under 5 seconds, with no model call |
| T12 | The key-leak grep over every committable file finds nothing |
| T13 | Saved results are used before the model; a key for another CSV or prompt version never matches; Re-run skips them |
| T14 | A busy model (429 / timeout) is retried once and reported; a second failure fails cleanly; other errors are not retried |

## Data and privacy

Only public reviews. User names and avatars were never stored; emails, phone numbers, PAN and labelled account numbers are masked (`[redacted]`). The CSV is a committed snapshot and is never scraped again. `collect_reviews.py` (v2, `MAX_REVIEWS=9000`) is included for reference.

| Metric | Value |
|---|---|
| Raw rows | 9,000 |
| After exact duplicates removed | 4,264 |
| Dropped: under 8 words | 2,848 |
| Dropped: non-Latin script | 42 |
| **Clean rows** | **1,374** |
| Rating split 1★…5★ | 536 · 71 · 102 · 133 · 532 (average 3.04) |

## Limits

- Play Store only, a fixed 74-day snapshot (not the full 84 days).
- About 9% of clean reviews are Hinglish. They stay in the analysis, but are never used as quotes.
- Only brokerage has official fact pages wired up. A different top fee would need sources added in `lib/feeSources.ts`.
- The model can still group reviews loosely. Code checks every ID, count, quote and evidence review against the CSV, but the theme wording is the model's.
- The Zapier backend is not built.

## Deliverables

| Item | Path |
|---|---|
| Weekly pulse | [docs/weekly_pulse.md](docs/weekly_pulse.md) · [docs/weekly_pulse.pdf](docs/weekly_pulse.pdf) |
| Doc entry that was appended | [docs/notes_snippet.md](docs/notes_snippet.md) |
| Email draft | [docs/email_draft.txt](docs/email_draft.txt) · [docs/email_draft.eml](docs/email_draft.eml) |
| Reviews sample (50 rows) | [data/01_reviews/reviews_sample.csv](data/01_reviews/reviews_sample.csv) |
| Sources (5 URLs) | [docs/sources.md](docs/sources.md) |
| PRD v1.1 | [docs/PRD.md](docs/PRD.md) |
