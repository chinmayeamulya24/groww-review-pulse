import fs from "fs";
import { z } from "zod";
import { abs, config } from "./config";
import { loadReviews } from "./reviews";
import { prefilter, FEE_REGEX, FEE_LABEL } from "./prefilter";
import { isEligibleQuote, trimQuote } from "./eligibility";
import { llmJson } from "./llm";
import type { Insights, Quote, Review, Theme, WindowKey } from "./types";

const LlmShape = z.object({
  themes: z.array(z.object({
    name: z.string().min(1),
    description: z.string().default(""),
    sentiment: z.enum(["negative", "mixed", "positive"]).catch("mixed"),
    review_ids: z.array(z.string()).default([]),
  })).min(1),
  top_themes: z.array(z.string()).min(1),
  quote_ids: z.array(z.string()).default([]),
  fee_issue: z.object({
    confusion: z.string().default(""),
    high_or_expensive_ids: z.array(z.string()).default([]),
    hidden_or_unexpected_ids: z.array(z.string()).default([]),
    unclear_ids: z.array(z.string()).default([]),
    evidence_review_ids: z.array(z.string()).default([]),
  }),
  key_observation: z.string().default(""),
  action_ideas: z.array(z.string()).default([]),
});
type LlmOut = z.infer<typeof LlmShape>;

const prompt = () => fs.readFileSync(abs("prompts", "insights.md"), "utf8");
// Short ids (first 8 chars) and trimmed text keep the prompt small; code maps them back to full ids.
const slim = (r: Review) => ({ id: r.review_id.slice(0, 8), rating: r.rating, text: r.text.slice(0, 300) });

function build(feeName: string, reviews: Review[], feeReviews: Review[]): string {
  return prompt()
    .replace(/{{FEE_NAME}}/g, FEE_LABEL[feeName] || feeName)
    .replace("{{MAX_THEMES}}", String(config.analysis.max_themes))
    .replace("{{TOP_THEMES}}", String(config.analysis.top_themes))
    .replace("{{REVIEWS}}", JSON.stringify(reviews.map(slim)))
    .replace("{{FEE_REVIEWS}}", JSON.stringify(feeReviews.map(slim)));
}

const uniq = <T,>(a: T[]) => [...new Set(a)];

/**
 * Step 1. The LLM groups reviews and picks IDs; code then checks everything it can:
 * unknown IDs are dropped, counts are recomputed, quotes are printed from the CSV (D3),
 * and the fee issue must have enough real evidence reviews (M3).
 */
export async function runInsights(w: WindowKey): Promise<Insights> {
  const pf = prefilter(w);
  const { rows } = loadReviews();
  const byId = new Map(rows.map((r) => [r.review_id, r]));
  // The prompt uses 8-character ids. Resolve whatever the model returns (short or full) back to the real id.
  const byShort = new Map(rows.map((r) => [r.review_id.slice(0, 8), r.review_id]));
  const real = (id: string) => (byId.has(id) ? id : byShort.get(String(id).slice(0, 8)) ?? "");
  const realList = (ids: string[]) => ids.map(real).filter(Boolean);
  const windowIds = new Set(pf.sample.map((r) => r.review_id));
  const feeIds = new Set(pf.fee.evidence.map((r) => r.review_id));
  const feeName = pf.fee.fee;
  const feeRe = FEE_REGEX[feeName];

  let out: LlmOut = await llmJson(
    "You return only valid JSON. You never invent review ids.",
    build(feeName, pf.sample, pf.fee_flagged),
    LlmShape,
  );

  // M3 check: if the model returned fewer than 3 valid evidence reviews, retry once.
  const validEvidence = (o: LlmOut) => uniq(realList(o.fee_issue.evidence_review_ids)).filter((id) => feeIds.has(id) && feeRe.test(byId.get(id)!.text));
  if (validEvidence(out).length < config.analysis.min_fee_evidence) {
    out = await llmJson(
      "You return only valid JSON. You never invent review ids.",
      build(feeName, pf.sample, pf.fee_flagged) + `\n\nIMPORTANT: fee_issue.evidence_review_ids must contain at least ${config.analysis.min_fee_evidence} ids taken from FEE_REVIEWS.`,
      LlmShape,
    );
  }

  // --- themes: drop unknown ids, recompute counts, cap at max, sort by count ---
  const themes: Theme[] = out.themes
    .map((t) => {
      const ids = uniq(realList(t.review_ids)).filter((id) => windowIds.has(id));
      return { name: t.name.trim(), description: t.description.trim(), sentiment: t.sentiment, review_ids: ids, count: ids.length };
    })
    .filter((t) => t.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, config.analysis.max_themes);
  if (!themes.length) throw new Error("The model did not return any theme backed by real reviews.");

  // top themes must be real theme names; fill from the largest themes if needed
  const names = new Set(themes.map((t) => t.name));
  let top = uniq(out.top_themes.map((n) => n.trim())).filter((n) => names.has(n));
  for (const t of themes) if (top.length < config.analysis.top_themes && !top.includes(t.name)) top.push(t.name);
  top = top.slice(0, config.analysis.top_themes);

  // --- quotes (D3): LLM proposes ids, code prints text from the CSV ---
  const quotes: Quote[] = [];
  const used = new Set<string>();
  top.forEach((themeName, i) => {
    const theme = themes.find((t) => t.name === themeName)!;
    const proposed = out.quote_ids[i] ? real(out.quote_ids[i]) : "";
    let pick: Review | undefined;
    const p = proposed ? byId.get(proposed) : undefined;
    if (p && theme.review_ids.includes(p.review_id) && isEligibleQuote(p) && !used.has(p.review_id)) pick = p;
    if (!pick) {
      pick = theme.review_ids.map((id) => byId.get(id)!).filter((r) => r && isEligibleQuote(r) && !used.has(r.review_id)).sort((a, b) => b.thumbs_up - a.thumbs_up)[0];
    }
    if (!pick) {
      // last resort: best eligible review anywhere in the window, so we still show 3 real quotes
      pick = pf.sample.filter((r) => isEligibleQuote(r) && !used.has(r.review_id)).sort((a, b) => b.thumbs_up - a.thumbs_up)[0];
    }
    if (pick) {
      used.add(pick.review_id);
      quotes.push({ review_id: pick.review_id, rating: pick.rating, date: pick.date.slice(0, 10), text: trimQuote(pick.text), theme: themeName });
    }
  });
  if (quotes.length < config.analysis.quotes) throw new Error(`Only ${quotes.length} eligible quotes were found in this window.`);

  // --- fee issue (M3): evidence must exist and mention the fee; breakdown counts are recomputed ---
  let evidence = validEvidence(out);
  if (evidence.length < config.analysis.min_fee_evidence) {
    // fall back to the highest-scoring real fee reviews rather than failing the whole run
    evidence = uniq([...evidence, ...pf.fee.evidence.map((r) => r.review_id)]).slice(0, config.analysis.min_fee_evidence + 2);
  }
  const inFee = (ids: string[]) => uniq(realList(ids)).filter((id) => feeIds.has(id) && feeRe.test(byId.get(id)!.text));
  const high = inFee(out.fee_issue.high_or_expensive_ids);
  const hidden = inFee(out.fee_issue.hidden_or_unexpected_ids).filter((id) => !high.includes(id));
  const unclear = inFee(out.fee_issue.unclear_ids).filter((id) => !high.includes(id) && !hidden.includes(id));
  // Evidence = every review the model classified (all verified to exist and to mention the fee) plus what it cited.
  evidence = uniq([...evidence, ...high, ...hidden, ...unclear]);

  const evidenceMap: Insights["evidence"] = {};
  const addEv = (id: string) => {
    const r = byId.get(id);
    if (r) evidenceMap[id] = { review_id: id, rating: r.rating, date: r.date.slice(0, 10), text: r.text };
  };
  themes.forEach((t) => t.review_ids.forEach(addEv));
  evidence.forEach(addEv);
  quotes.forEach((q) => addEv(q.review_id));

  return {
    window: w,
    window_label: pf.window_label,
    fee_window_label: "the full 74-day window",
    review_count: pf.window_rows,
    fee_review_count: pf.fee.evidence.length,
    themes,
    top_themes: top,
    quotes,
    fee_issue: {
      fee_name: feeName,
      confusion: out.fee_issue.confusion.trim(),
      breakdown: { high_or_expensive: high.length, hidden_or_unexpected: hidden.length, unclear: unclear.length },
      evidence_review_ids: evidence,
      mention_count: pf.fee.counts[feeName],
      total_fee_mentions: pf.fee.counts,
    },
    key_observation: out.key_observation.trim(),
    action_ideas: out.action_ideas.slice(0, 3).map((s) => s.trim()),
    evidence: evidenceMap,
    generated_at: new Date().toISOString(),
  };
}

