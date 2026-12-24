import { cached, cacheKey, type Source } from "./cache";
import { runInsights } from "./insights";
import { runPulse } from "./pulse";
import { runExplainer } from "./explainer";
import { withBusyRetry } from "./llm";
import { validateExplainer, validateInsights, validatePulse } from "./validate";
import type { Explainer, Insights, Pulse, WindowKey } from "./types";

// Each step's result is looked up in this order: committed seed -> runtime cache -> a fresh LLM run.
// "Re-run (ignore cache)" (refresh = true) skips the first two. A fresh run that hits a busy Gemini
// (429 / 5xx / timeout) is retried ONCE automatically, and the response says it happened (retried: true).
// Anything handed in by the page is re-validated against the CSV before it is used.

type Meta = { cached: boolean; source: Source; retried: boolean };

async function step<T>(key: string, refresh: boolean, fn: () => Promise<T>): Promise<{ value: T } & Meta> {
  let retried = false;
  const r = await cached<T>(key, refresh, () => withBusyRetry(fn, () => { retried = true; }));
  return { ...r, retried };
}

export async function getInsights(w: WindowKey, refresh = false) {
  return step<Insights>(cacheKey("insights", w), refresh, () => runInsights(w));
}

export async function getPulse(w: WindowKey, refresh = false, given?: Insights) {
  const ins = given ? validateInsights(given) : (await getInsights(w, false)).value;
  const r = await step<Pulse>(cacheKey("pulse", w, ins.generated_at), refresh, () => runPulse(ins));
  return { ...r, insights: ins };
}

export async function getExplainer(w: WindowKey, refresh = false, given?: Insights) {
  const ins = given ? validateInsights(given) : (await getInsights(w, false)).value;
  const r = await step<Explainer>(cacheKey("explainer", "full", ins.generated_at), refresh, () => runExplainer(ins));
  return { ...r, insights: ins };
}

/** Everything the approval step needs, validated. Uses what the page sent, or falls back to the cache. */
export async function gatherForApproval(w: WindowKey, given?: { insights?: Insights; pulse?: Pulse; explainer?: Explainer }) {
  const ins = given?.insights ? validateInsights(given.insights) : (await getInsights(w)).value;
  const pulse = given?.pulse ? validatePulse(given.pulse, ins) : (await getPulse(w, false, ins)).value;
  const explainer = given?.explainer ? validateExplainer(given.explainer, ins) : (await getExplainer(w, false, ins)).value;
  return { ins, pulse, explainer };
}
