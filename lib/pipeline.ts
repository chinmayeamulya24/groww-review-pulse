import { cached, cacheKey } from "./cache";
import { runInsights } from "./insights";
import { runPulse } from "./pulse";
import { runExplainer } from "./explainer";
import type { Explainer, Insights, Pulse, WindowKey } from "./types";

// Each step is cached on sha256(csv) + window + step + prompt version (+ upstream result for later steps).
export async function getInsights(w: WindowKey, refresh = false) {
  return cached<Insights>(cacheKey("insights", w), refresh, () => runInsights(w));
}

export async function getPulse(w: WindowKey, refresh = false) {
  const { value: ins } = await getInsights(w, false);
  const r = await cached<Pulse>(cacheKey("pulse", w, ins.generated_at), refresh, () => runPulse(ins));
  return { ...r, insights: ins };
}

export async function getExplainer(w: WindowKey, refresh = false) {
  const { value: ins } = await getInsights(w, false);
  const r = await cached<Explainer>(cacheKey("explainer", "full", ins.generated_at), refresh, () => runExplainer(ins));
  return { ...r, insights: ins };
}
