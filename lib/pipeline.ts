import { cached, cacheKey } from "./cache";
import { runInsights } from "./insights";
import { runPulse } from "./pulse";
import { runExplainer } from "./explainer";
import { validateExplainer, validateInsights, validatePulse } from "./validate";
import type { Explainer, Insights, Pulse, WindowKey } from "./types";

// Each step is cached on sha256(csv) + window + step + prompt version (+ upstream result for later steps).
// On Vercel the cache lives in /tmp (per instance), so every later step can also receive the earlier result
// from the page. Anything handed in is re-validated against the CSV before it is used.

export async function getInsights(w: WindowKey, refresh = false) {
  return cached<Insights>(cacheKey("insights", w), refresh, () => runInsights(w));
}

export async function getPulse(w: WindowKey, refresh = false, given?: Insights) {
  const ins = given ? validateInsights(given) : (await getInsights(w, false)).value;
  const r = await cached<Pulse>(cacheKey("pulse", w, ins.generated_at), refresh, () => runPulse(ins));
  return { ...r, insights: ins };
}

export async function getExplainer(w: WindowKey, refresh = false, given?: Insights) {
  const ins = given ? validateInsights(given) : (await getInsights(w, false)).value;
  const r = await cached<Explainer>(cacheKey("explainer", "full", ins.generated_at), refresh, () => runExplainer(ins));
  return { ...r, insights: ins };
}

/** Everything the approval step needs, validated. Uses what the page sent, or falls back to the cache. */
export async function gatherForApproval(w: WindowKey, given?: { insights?: Insights; pulse?: Pulse; explainer?: Explainer }) {
  const ins = given?.insights ? validateInsights(given.insights) : (await getInsights(w)).value;
  const pulse = given?.pulse ? validatePulse(given.pulse, ins) : (await getPulse(w, false, ins)).value;
  const explainer = given?.explainer ? validateExplainer(given.explainer, ins) : (await getExplainer(w, false, ins)).value;
  return { ins, pulse, explainer };
}
