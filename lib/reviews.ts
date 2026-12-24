import fs from "fs";
import crypto from "crypto";
import Papa from "papaparse";
import { abs, config } from "./config";
import type { Review, WindowKey } from "./types";

let cache: { rows: Review[]; hash: string } | null = null;

export function loadReviews(): { rows: Review[]; hash: string } {
  if (cache) return cache;
  const raw = fs.readFileSync(abs(config.reviews.csv), "utf8");
  const parsed = Papa.parse<Record<string, string>>(raw, { header: true, skipEmptyLines: true });
  const rows: Review[] = parsed.data
    .map((r) => ({
      review_id: r.review_id,
      date: new Date(r.date).toISOString(),
      rating: Number(r.rating),
      text: (r.text || "").trim(),
      thumbs_up: Number(r.thumbs_up) || 0,
      app_version: r.app_version || null,
      source: r.source || "play_store",
    }))
    .filter((r) => r.review_id && r.text && r.rating >= 1 && r.rating <= 5);
  // Hash the CSV with line endings normalised to LF. Git on Windows checks the file out with CRLF, while Vercel builds
  // from the repo copy with LF; without this the hash (and so every committed seed key) would differ between them.
  cache = { rows, hash: crypto.createHash("sha256").update(raw.replace(/\r\n/g, "\n")).digest("hex").slice(0, 16) };
  return cache;
}

export function dataEnd(rows: Review[]): Date {
  return new Date(Math.max(...rows.map((r) => +new Date(r.date))));
}

const day = (d: Date) => d.toISOString().slice(0, 10);

/** Reviews inside the chosen window. "recent" = last N days ending at the newest review. */
export function windowRows(rows: Review[], w: WindowKey): { rows: Review[]; label: string } {
  const end = dataEnd(rows);
  if (w === "full") {
    const start = new Date(Math.min(...rows.map((r) => +new Date(r.date))));
    const days = Math.round((+end - +start) / 864e5) + 1;
    return { rows, label: `${day(start)} to ${day(end)}, ${days} days` };
  }
  const start = new Date(+end - (config.analysis.recent_window_days - 1) * 864e5);
  start.setUTCHours(0, 0, 0, 0);
  const r = rows.filter((x) => +new Date(x.date) >= +start);
  return { rows: r, label: `${day(start)} to ${day(end)}, ${config.analysis.recent_window_days} days` };
}

export function profile() {
  const { rows, hash } = loadReviews();
  const split: Record<string, number> = { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 };
  for (const r of rows) split[String(r.rating)]++;
  const avg = rows.reduce((a, r) => a + r.rating, 0) / rows.length;
  const recent = windowRows(rows, "recent");
  const full = windowRows(rows, "full");
  return {
    rows: rows.length,
    csv_hash: hash,
    date_range: [day(new Date(Math.min(...rows.map((r) => +new Date(r.date))))), day(dataEnd(rows))],
    rating_split: split,
    avg_rating: Math.round(avg * 100) / 100,
    windows: { recent: { label: recent.label, rows: recent.rows.length }, full: { label: full.label, rows: full.rows.length } },
  };
}
