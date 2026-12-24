export {};
/**
 * Builds the committed "saved results" in data/seed/ : both windows (last 7 days, full 74 days) x all 3 steps
 * (insights, pulse, explainer) = 6 files, each from a FRESH Gemini run, validated against the CSV before it is saved.
 *
 * The app reads data/seed/ BEFORE it calls Gemini, so a reviewer's first run is instant. Each file is named by the cache key
 * sha256(csv) + window + step + prompt version (+ upstream result), so a seed made for a different CSV or prompt version never
 * matches and the app simply falls through to a fresh LLM run.
 *
 * Resumable: finished steps are kept in a work folder (data/.seed-work, git-ignored), so if Gemini rate-limits halfway,
 * running it again continues where it stopped instead of starting over.
 *
 * Usage:  NODE_OPTIONS=--use-system-ca npm run seed        (needs GEMINI_API_KEY in .env.local)
 *         npm run seed -- --restart                         (throw away the work folder and start over)
 * Run it again whenever data/01_reviews/reviews_clean.csv, the prompts, or config.json "prompt_version" change.
 */
import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
import fs from "fs";
import path from "path";

const work = path.join(process.cwd(), "data", ".seed-work");
if (process.argv.includes("--restart")) fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
process.env.OUT_DIR = work; // the runtime cache for this script = the resumable work folder

import { config } from "../lib/config";
import { cacheKey } from "../lib/cache";
import { loadReviews } from "../lib/reviews";
import { getExplainer, getInsights, getPulse } from "../lib/pipeline";
import { validateExplainer, validateInsights, validatePulse } from "../lib/validate";
import type { WindowKey } from "../lib/types";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** About 10 s between model calls, to stay under the free-tier per-minute limit. */
let calls = 0;
const gap = async () => { if (calls++ > 0) await sleep(10000); };

/** Patient retry for the one-off seed build: free-tier rate limits can last a minute or more. */
async function retry<T>(label: string, fn: () => Promise<T>): Promise<T> {
  const waits = [30, 60, 90, 120];
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= waits.length) throw e;
      console.log(`  ${label} failed (${(e as Error).message.slice(0, 80)}); waiting ${waits[i]} s (retry ${i + 1}/${waits.length})`);
      await sleep(waits[i] * 1000);
    }
  }
}

(async () => {
  const seedDir = path.join(process.cwd(), "data", "seed");
  const files: { window: string; step: string; key: string }[] = [];
  const tag = (r: { source: string }) => (r.source === "fresh" ? "fresh Gemini run" : "resumed from work folder");

  for (const w of ["recent", "full"] as WindowKey[]) {
    console.log(`\n== window: ${w}`);
    // refresh=false here: the work folder holds only results produced by THIS script (fresh runs), so a resume is safe.
    // It never reads data/seed/ for its own input because seeds and the work folder are different directories.
    await gap();
    let t = Date.now();
    const ins = await retry("insights", () => getInsights(w, false));
    validateInsights(ins.value);
    files.push({ window: w, step: "insights", key: cacheKey("insights", w) });
    console.log(`  insights  ${((Date.now() - t) / 1000).toFixed(1)}s  ${tag(ins)}  ${ins.value.themes.length} themes, ${ins.value.fee_issue.evidence_review_ids.length} evidence, ${ins.value.window_label}`);

    await gap();
    t = Date.now();
    const pulse = await retry("pulse", () => getPulse(w, false, ins.value));
    validatePulse(pulse.value, ins.value);
    files.push({ window: w, step: "pulse", key: cacheKey("pulse", w, ins.value.generated_at) });
    console.log(`  pulse     ${((Date.now() - t) / 1000).toFixed(1)}s  ${tag(pulse)}  ${pulse.value.words} words`);

    await gap();
    t = Date.now();
    const ex = await retry("explainer", () => getExplainer(w, false, ins.value));
    validateExplainer(ex.value, ins.value);
    files.push({ window: w, step: "explainer", key: cacheKey("explainer", "full", ins.value.generated_at) });
    console.log(`  explainer ${((Date.now() - t) / 1000).toFixed(1)}s  ${tag(ex)}  ${ex.value.bullets.length} bullets`);
  }

  // All 6 done: publish them to data/seed/ in one go.
  fs.rmSync(seedDir, { recursive: true, force: true });
  fs.mkdirSync(seedDir, { recursive: true });
  for (const f of files) fs.copyFileSync(path.join(work, "cache", `${f.key}.json`), path.join(seedDir, `${f.key}.json`));
  fs.writeFileSync(path.join(seedDir, "manifest.json"), JSON.stringify({
    note: "Committed results from fresh Gemini runs. File names are cache keys: sha256(csv) + window + step + prompt version. Rebuild with: npm run seed -- --restart",
    csv_hash: loadReviews().hash,
    prompt_version: config.prompt_version,
    llm_model: process.env.LLM_MODEL,
    built_at: new Date().toISOString(),
    files: files.map(({ window, step, key }) => ({ window, step, file: `${key}.json` })),
  }, null, 2));
  fs.rmSync(work, { recursive: true, force: true });
  const bytes = fs.readdirSync(seedDir).reduce((n, f) => n + fs.statSync(path.join(seedDir, f)).size, 0);
  console.log(`\nSaved ${files.length} seed files + manifest to data/seed/ (${(bytes / 1024).toFixed(0)} KB)`);
})().catch((e) => { console.error("make-seed stopped:", e.message, "\nRun `npm run seed` again to resume."); process.exit(1); });
