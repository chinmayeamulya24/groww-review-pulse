import { config } from "./config";
import { loadReviews, windowRows } from "./reviews";
import type { Review, WindowKey } from "./types";

// Word-bounded fee regexes (same ones as collect_reviews.py).
export const FEE_REGEX: Record<string, RegExp> = {
  brokerage: /\bbrokerage\b/i,
  dp_charge: /\bdp\s*charges?\b|\bdepository\b/i,
  exit_load: /\bexit\s*load\b/i,
  amc_annual: /\bamc\b|\bannual maintenance\b/i,
  stamp_duty: /\bstamp\s*duty\b/i,
  gst: /\bgst\b/i,
  stt: /\bstt\b/i,
  mtf_interest: /\bmtf\b|\bmargin\s*(?:trading\s*)?interest\b/i,
  expense_ratio: /\bexpense\s*ratio\b|\bter\b/i,
  hidden_or_deducted: /\bhidden\s*charges?\b|\bextra\s*charges?\b|\bdeducted\b|\bcuts?\b/i,
};
export const ANY_FEE_RE = /\bfees?\b|\bcharges?\b|\bcharged\b/i;

export const FEE_LABEL: Record<string, string> = {
  brokerage: "Brokerage",
  dp_charge: "DP charges",
  exit_load: "Exit load",
  amc_annual: "AMC (annual maintenance)",
  stamp_duty: "Stamp duty",
  gst: "GST",
  stt: "STT",
  mtf_interest: "MTF interest",
  expense_ratio: "Expense ratio",
  hidden_or_deducted: "Hidden / deducted charges",
};

/** Fees we can explain from official pages. "hidden_or_deducted" is a symptom bucket, not a fee. */
const SPECIFIC_FEES = Object.keys(FEE_REGEX).filter((k) => k !== "hidden_or_deducted");

export const score = (r: Review) => (r.rating <= 3 ? 2 : 1) + r.thumbs_up;

export function feeCounts(rows: Review[]): Record<string, number> {
  const c: Record<string, number> = {};
  for (const k of Object.keys(FEE_REGEX)) c[k] = rows.filter((r) => FEE_REGEX[k].test(r.text)).length;
  c.any_fee_or_charge = rows.filter((r) => ANY_FEE_RE.test(r.text)).length;
  return c;
}

/** The specific fee with the most mentions that has at least `min` evidence reviews. */
export function pickTopFee(rows: Review[]): { fee: string; counts: Record<string, number>; evidence: Review[] } | null {
  const counts = feeCounts(rows);
  const ranked = SPECIFIC_FEES.map((k) => [k, counts[k]] as const).sort((a, b) => b[1] - a[1]);
  const [fee, n] = ranked[0];
  if (n < config.analysis.min_fee_evidence) return null;
  const evidence = rows.filter((r) => FEE_REGEX[fee].test(r.text)).sort((a, b) => score(b) - score(a));
  return { fee, counts, evidence };
}

export type Prefilter = {
  window: WindowKey;
  window_label: string;
  sample: Review[]; // sent to the LLM
  fee_flagged: Review[]; // over the full window, for the fee issue
  fee: { fee: string; counts: Record<string, number>; evidence: Review[] };
  window_rows: number;
  full_rows: number;
};

export function prefilter(w: WindowKey): Prefilter {
  const { rows } = loadReviews();
  const win = windowRows(rows, w);
  const sample = [...win.rows].sort((a, b) => score(b) - score(a)).slice(0, config.analysis.llm_sample_size);
  // D4: the fee issue is always detected over the full window.
  const top = pickTopFee(rows);
  if (!top) throw new Error("No specific fee has enough supporting reviews in the dataset.");
  const fee_flagged = top.evidence.slice(0, config.analysis.fee_sample_cap);
  return { window: w, window_label: win.label, sample, fee_flagged, fee: top, window_rows: win.rows.length, full_rows: rows.length };
}
