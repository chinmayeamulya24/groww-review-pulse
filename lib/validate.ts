import { config } from "./config";
import { loadReviews } from "./reviews";
import { FEE_REGEX, pickTopFee } from "./prefilter";
import { isEligibleQuote, isFaithfulQuote } from "./eligibility";
import { ADVICE_RE } from "./explainer";
import { wordCount } from "./pulse";
import { loadManifest } from "./feeSources";
import type { Explainer, Insights, Pulse } from "./types";

export class ValidationError extends Error {}
const bad = (m: string): never => { throw new ValidationError(m); };

/**
 * The API is stateless (Vercel functions share no disk), so the UI hands each step's result back to the next step.
 * Everything that can be checked against the CSV is re-checked here, so a tampered or stale payload is rejected.
 */
export function validateInsights(ins: Insights): Insights {
  if (!ins || typeof ins !== "object") return bad("Missing insights.");
  const { rows } = loadReviews();
  const byId = new Map(rows.map((r) => [r.review_id, r]));
  if (!Array.isArray(ins.themes) || ins.themes.length < 1 || ins.themes.length > config.analysis.max_themes) bad("Themes out of range.");
  if (!Array.isArray(ins.top_themes) || ins.top_themes.length !== config.analysis.top_themes) bad("Top themes must be exactly 3.");
  const names = new Set(ins.themes.map((t) => t.name));
  if (!ins.top_themes.every((n) => names.has(n))) bad("A top theme is not in the theme list.");
  for (const t of ins.themes) {
    if (!t.review_ids.every((id) => byId.has(id))) bad("A theme references a review that does not exist.");
    if (t.count !== t.review_ids.length) bad("Theme count does not match its reviews.");
  }
  if (!Array.isArray(ins.quotes) || ins.quotes.length !== config.analysis.quotes) bad("Exactly 3 quotes required.");
  for (const q of ins.quotes) {
    const r = byId.get(q.review_id);
    if (!r || !isFaithfulQuote(q.text, r.text) || !isEligibleQuote(r)) bad("A quote is not word-for-word from an eligible review.");
  }
  const fee = ins.fee_issue;
  if (!fee || !FEE_REGEX[fee.fee_name]) bad("Unknown fee.");
  const top = pickTopFee(rows);
  if (!top || top.fee !== fee.fee_name) bad("The fee issue is not the most-mentioned specific fee.");
  if (new Set(fee.evidence_review_ids).size < config.analysis.min_fee_evidence) bad("Fee issue needs 3 or more evidence reviews.");
  for (const id of fee.evidence_review_ids) {
    const r = byId.get(id);
    if (!r || !FEE_REGEX[fee.fee_name].test(r.text)) bad("Fee evidence must be real reviews that mention the fee.");
  }
  // Evidence texts shown in the UI must match the CSV.
  for (const [id, e] of Object.entries(ins.evidence || {})) if (byId.get(id)?.text !== e.text) bad("Evidence text does not match the CSV.");
  return ins;
}

export function validatePulse(p: Pulse, ins: Insights): Pulse {
  if (!p || typeof p.markdown !== "string") return bad("Missing pulse.");
  const words = wordCount(p.markdown);
  if (words > config.outputs.pulse_max_words) bad(`Pulse is ${words} words; the limit is ${config.outputs.pulse_max_words}.`);
  for (const s of ["Top themes", "What users are saying", "Key observation", "Action ideas"]) if (!p.markdown.includes(`## ${s}`)) bad(`Pulse is missing the "${s}" section.`);
  for (const q of ins.quotes) if (!p.markdown.includes(q.text)) bad("The pulse changed a quote.");
  return { ...p, words };
}

export function validateExplainer(e: Explainer, ins: Insights): Explainer {
  if (!e || !Array.isArray(e.bullets)) return bad("Missing explainer.");
  if (e.fee_name !== ins.fee_issue.fee_name) bad("The explainer is for a different fee than the insights.");
  if (e.bullets.length < 1 || e.bullets.length > config.outputs.explainer_max_bullets) bad("Explainer must have 1 to 6 bullets.");
  if (e.bullets.some((b) => ADVICE_RE.test(b))) bad("Explainer contains advice words.");
  const allowed = new Set(loadManifest().map((m) => m.url));
  if (!Array.isArray(e.sources) || e.sources.length !== 2 || !e.sources.every((s) => allowed.has(s.url))) bad("Explainer must cite exactly 2 allow-listed official links.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.last_checked)) bad("Missing last-checked date.");
  return e;
}
