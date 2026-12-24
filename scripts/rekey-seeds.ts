export {};
/**
 * Renames the committed seed files to the current cache keys WITHOUT calling the model.
 * Use after a change to how the key is computed (for example the CSV hash now normalises line endings).
 * Each key is recomputed from the seed's own data: insights -> (window); pulse/explainer -> (window, insights.generated_at).
 * Usage: tsx scripts/rekey-seeds.ts
 */
import fs from "fs";
import path from "path";
import { config } from "../lib/config";
import { cacheKey } from "../lib/cache";
import { loadReviews } from "../lib/reviews";

const dir = path.join(process.cwd(), "data", "seed");
const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
type F = { window: "recent" | "full"; step: "insights" | "pulse" | "explainer"; file: string };
const files: F[] = manifest.files;

// generated_at of each window's insights links the pulse/explainer keys to it
const genAt: Record<string, string> = {};
for (const f of files.filter((x) => x.step === "insights")) genAt[f.window] = JSON.parse(fs.readFileSync(path.join(dir, f.file), "utf8")).generated_at;

const out: F[] = [];
for (const f of files) {
  const key = f.step === "insights" ? cacheKey("insights", f.window)
    : f.step === "pulse" ? cacheKey("pulse", f.window, genAt[f.window])
    : cacheKey("explainer", "full", genAt[f.window]);
  const next = `${key}.json`;
  if (next !== f.file) fs.renameSync(path.join(dir, f.file), path.join(dir, next));
  out.push({ ...f, file: next });
  console.log(`${f.window.padEnd(6)} ${f.step.padEnd(9)} ${f.file} -> ${next}`);
}
manifest.files = out;
manifest.csv_hash = loadReviews().hash;
manifest.prompt_version = config.prompt_version;
fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 2));
console.log(`csv_hash now ${manifest.csv_hash}`);
