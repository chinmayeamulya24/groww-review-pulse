"""Collect + noise-check Groww Play Store reviews (last 84 days).  v2

Run:
    pip install google-play-scraper pandas
    python collect_reviews.py

Outputs (written to ./data/01_reviews/):
    reviews_raw.csv, reviews_clean.csv, reviews_sample.csv, data_profile.json
Paste the printed DATA PROFILE back into chat so it can go into the PRD.
"""
import json
import re
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pandas as pd
from google_play_scraper import Sort, reviews

APP_ID = "com.nextbillion.groww"
WINDOW_DAYS = 84          # 12 weeks
MAX_REVIEWS = 9000
MIN_WORDS = 8
BATCH = 200
SLEEP_S = 1.5             # pause between batches to avoid rate limits

OUT = Path("data/01_reviews")
OUT.mkdir(parents=True, exist_ok=True)
cutoff = datetime.now(timezone.utc) - timedelta(days=WINDOW_DAYS)

# ---------- 1. Scrape (newest first, paginate, polite delay, retry) ----------
rows, token = [], None
while len(rows) < MAX_REVIEWS:
    for attempt in range(3):
        try:
            batch, token = reviews(
                APP_ID, lang="en", country="in", sort=Sort.NEWEST,
                count=BATCH, continuation_token=token,
            )
            break
        except Exception as e:  # network / rate limit
            print(f"batch failed ({e}); retry {attempt + 1}/3")
            time.sleep(5 * (attempt + 1))
    else:
        print("giving up after 3 failed attempts; keeping what we have")
        break
    if not batch:
        break
    for r in batch:
        rows.append({
            "review_id": r["reviewId"],
            "date": r["at"],
            "rating": r["score"],
            "text": r["content"] or "",
            "thumbs_up": r["thumbsUpCount"],
            "app_version": r.get("appVersion"),
        })  # userName / userImage deliberately NOT stored
    oldest = batch[-1]["at"].replace(tzinfo=timezone.utc)
    print(f"fetched {len(rows)} (oldest {oldest.date()})")
    if oldest < cutoff or token is None:
        break
    time.sleep(SLEEP_S)

if not rows:
    raise SystemExit("No reviews fetched. Check network / try again later.")

raw = pd.DataFrame(rows)
raw["date"] = pd.to_datetime(raw["date"], utc=True)
raw.to_csv(OUT / "reviews_raw.csv", index=False)

# ---------- 2. Clean + noise checks ----------
# PII: word-bounded, so amounts/order IDs inside text are not over-redacted
PII = [
    r"[\w.+-]+@[\w-]+\.[\w.]+",                         # email
    r"(?<!\d)(?:\+91[\s-]?)?[6-9]\d{9}(?!\d)",          # Indian mobile
    r"\b[A-Z]{5}[0-9]{4}[A-Z]\b",                       # PAN
    r"(?<!\d)\d{4}\s?\d{4}\s?\d{4}(?!\d)",              # Aadhaar (12 digits)
    r"\b(?:a/?c|account|folio|acct)\D{0,5}\d{9,18}\b",  # account/folio numbers only when labelled
]
PII_RE = [re.compile(p, re.IGNORECASE) for p in PII]


def mask(t: str) -> str:
    for p in PII_RE:
        t = p.sub("[redacted]", t)
    return t


def letter_ascii_ratio(t: str) -> float:
    """Share of LETTERS that are ASCII (ignores emoji, ₹, digits, punctuation)."""
    letters = [c for c in t if c.isalpha()]
    if not letters:
        return 0.0
    return sum(c.isascii() for c in letters) / len(letters)


prof = {"raw_rows": len(raw)}
df = raw[raw["date"] >= cutoff].copy()
prof["in_window"] = len(df)

df["text"] = df["text"].fillna("").str.strip()
df = df[df["text"] != ""]
prof["after_empty"] = len(df)

df = df.drop_duplicates("text")
prof["after_dupes"] = len(df)

df["words"] = df["text"].str.split().str.len()
prof["dropped_short_lt8_words"] = int((df["words"] < MIN_WORDS).sum())
df = df[df["words"] >= MIN_WORDS]

non_latin = df["text"].apply(lambda t: letter_ascii_ratio(t) < 0.8)
prof["dropped_non_latin_script"] = int(non_latin.sum())   # Devanagari etc.
df = df[~non_latin]
# Note: Hinglish in Latin script is KEPT (v1 limitation, documented in README).

prof["pii_masked_rows"] = int(df["text"].apply(lambda t: mask(t) != t).sum())
df["text"] = df["text"].apply(mask)

df["source"] = "play_store"
df = df.drop(columns="words").sort_values("date", ascending=False)
prof["clean_rows"] = len(df)

if df.empty:
    json.dump(prof, open(OUT / "data_profile.json", "w"), indent=2)
    raise SystemExit("No rows left after cleaning:\n" + json.dumps(prof, indent=2))

prof["date_range"] = [str(df["date"].min().date()), str(df["date"].max().date())]
prof["rating_split"] = {int(k): int(v) for k, v in df["rating"].value_counts().sort_index().items()}
prof["avg_rating"] = round(float(df["rating"].mean()), 2)

# ---------- 3. Fee signal (word-bounded regexes) ----------
FEES = {
    "brokerage":      r"\bbrokerage\b",
    "dp_charge":      r"\bdp\s*charges?\b|\bdepository\b",
    "exit_load":      r"\bexit\s*load\b",
    "amc_annual":     r"\bamc\b|\bannual maintenance\b",
    "stamp_duty":     r"\bstamp\s*duty\b",
    "gst":            r"\bgst\b",
    "stt":            r"\bstt\b",
    "mtf_interest":   r"\bmtf\b|\bmargin\s*(?:trading\s*)?interest\b",
    "expense_ratio":  r"\bexpense\s*ratio\b|\bter\b",
    "hidden_or_deducted": r"\bhidden\s*charges?\b|\bextra\s*charges?\b|\bdeducted\b|\bcuts?\b",
    "any_fee_or_charge":  r"\bfees?\b|\bcharges?\b|\bcharged\b",
}
prof["fee_mentions"] = {
    k: int(df["text"].str.contains(v, case=False, regex=True).sum()) for k, v in FEES.items()
}

# 2 example reviews for the top specific fee (helps the PRD)
specific = {k: v for k, v in prof["fee_mentions"].items() if k not in ("any_fee_or_charge",)}
top_fee = max(specific, key=specific.get)
ex = df[df["text"].str.contains(FEES[top_fee], case=False, regex=True)].head(3)
prof["top_fee_examples"] = {
    "fee": top_fee,
    "examples": [{"rating": int(r.rating), "text": r.text[:200]} for r in ex.itertuples()],
}

# ---------- 4. Save ----------
df.to_csv(OUT / "reviews_clean.csv", index=False)
df.head(50).to_csv(OUT / "reviews_sample.csv", index=False)
json.dump(prof, open(OUT / "data_profile.json", "w"), indent=2, default=str, ensure_ascii=False)
print("=== DATA PROFILE ===\n" + json.dumps(prof, indent=2, default=str, ensure_ascii=False))
