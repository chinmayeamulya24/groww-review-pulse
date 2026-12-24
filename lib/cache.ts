import fs from "fs";
import crypto from "crypto";
import { config, out, ensureDir } from "./config";
import { loadReviews } from "./reviews";

const dir = () => out("cache");

/** Key = sha256(csv) + window + step + prompt version (+ anything else that changes the result). */
export function cacheKey(step: string, window: string, extra = ""): string {
  const { hash } = loadReviews();
  return crypto.createHash("sha256").update([hash, window, step, config.prompt_version, extra].join("|")).digest("hex").slice(0, 24);
}

export function cacheGet<T>(key: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(`${dir()}/${key}.json`, "utf8")) as T;
  } catch {
    return null;
  }
}

export function cacheSet(key: string, value: unknown) {
  try {
    ensureDir(dir());
    fs.writeFileSync(`${dir()}/${key}.json`, JSON.stringify(value));
  } catch {
    /* a cache write failure must never break a request */
  }
}

export async function cached<T>(key: string, refresh: boolean, fn: () => Promise<T>): Promise<{ value: T; cached: boolean }> {
  if (!refresh) {
    const hit = cacheGet<T>(key);
    if (hit) return { value: hit, cached: true };
  }
  const value = await fn();
  cacheSet(key, value);
  return { value, cached: false };
}
