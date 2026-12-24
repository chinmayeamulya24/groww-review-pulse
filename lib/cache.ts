import fs from "fs";
import crypto from "crypto";
import { abs, config, out, ensureDir } from "./config";
import { loadReviews } from "./reviews";
import { LlmError } from "./llm";

/**
 * Two layers, checked in this order:
 *  1. SEED  (data/seed/*.json, committed to the repo, read-only, bundled with the deployment)
 *  2. CACHE (data/cache or /tmp/output/cache, written at runtime)
 * Both use the SAME key: sha256(csv) + window + step + prompt version (+ upstream result). So a seed file made for a
 * different CSV, window or prompt version simply never matches, and the app falls through to a fresh LLM run.
 * "Re-run (ignore cache)" skips both layers. If that fresh run hits the Gemini quota (429), the saved result is served
 * instead, marked source "seed_fallback", so the user sees saved results rather than an error.
 */
const cacheDir = () => out("cache");
const seedDir = () => abs("data", "seed");

export type Source = "seed" | "cache" | "fresh" | "seed_fallback";

/** Key = sha256(csv) + window + step + prompt version (+ anything else that changes the result). */
export function cacheKey(step: string, window: string, extra = ""): string {
  const { hash } = loadReviews();
  return crypto.createHash("sha256").update([hash, window, step, config.prompt_version, extra].join("|")).digest("hex").slice(0, 24);
}

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
}

export const seedGet = <T>(key: string): T | null => readJson<T>(`${seedDir()}/${key}.json`);
export const cacheGet = <T>(key: string): T | null => readJson<T>(`${cacheDir()}/${key}.json`);

export function cacheSet(key: string, value: unknown) {
  try {
    ensureDir(cacheDir());
    fs.writeFileSync(`${cacheDir()}/${key}.json`, JSON.stringify(value));
  } catch {
    /* a cache write failure must never break a request */
  }
}

/** A 429 from the model: the free-tier quota (per minute or per day) is used up. */
export const isQuota = (e: unknown) => e instanceof LlmError && e.kind === "busy" && /\b429\b/.test(e.message);

export async function cached<T>(key: string, refresh: boolean, fn: () => Promise<T>): Promise<{ value: T; cached: boolean; source: Source }> {
  if (!refresh) {
    const seed = seedGet<T>(key);
    if (seed) return { value: seed, cached: true, source: "seed" };
    const hit = cacheGet<T>(key);
    if (hit) return { value: hit, cached: true, source: "cache" };
  }
  try {
    const value = await fn();
    cacheSet(key, value);
    return { value, cached: false, source: "fresh" };
  } catch (e) {
    // Quota reached on a fresh run: show the saved result for this exact key instead of an error.
    if (isQuota(e)) {
      const saved = seedGet<T>(key) ?? cacheGet<T>(key);
      if (saved) return { value: saved, cached: true, source: "seed_fallback" };
    }
    throw e;
  }
}
