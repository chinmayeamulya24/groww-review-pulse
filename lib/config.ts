import fs from "fs";
import path from "path";

export type Config = {
  reviews: { app_id: string; window_days: number; min_words: number; csv: string };
  analysis: {
    max_themes: number; top_themes: number; quotes: number; llm_sample_size: number; fee_sample_cap: number;
    recent_window_days: number; min_fee_evidence: number; quote_min_words: number; quote_max_words: number;
  };
  outputs: { pulse_max_words: number; explainer_max_bullets: number; explainer_bullet_max_words: number; timezone: string };
  email: { subject_template: string };
  mcp: { backend: "local" | "zapier" };
  llm: { temperature: number; max_tokens: number };
  approval: { token_ttl_minutes: number };
  prompt_version: string;
};

export const ROOT = process.cwd();
export const abs = (...p: string[]) => path.join(ROOT, ...p);
export const config: Config = JSON.parse(fs.readFileSync(abs("config.json"), "utf8"));

// Vercel's disk is read-only except /tmp. Everything we generate goes under the output dir.
export const IS_VERCEL = !!process.env.VERCEL;
/** Read on every call so tests can point OUT_DIR at a temp folder. */
export const outDir = () => process.env.OUT_DIR || (IS_VERCEL ? "/tmp/output" : abs("data"));
export const out = (...p: string[]) => path.join(outDir(), ...p);
export const ensureDir = (d: string) => fs.mkdirSync(d, { recursive: true });

export function istDate(d = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: config.outputs.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
