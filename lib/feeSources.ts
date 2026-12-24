import fs from "fs";
import { abs } from "./config";

export type SourceInfo = {
  id: string; url: string; label: string; role: "fact" | "reference";
  status?: number; brokerage_mentions?: number; usable_as_fact?: boolean; saved?: boolean; checked_at?: string;
};

type Manifest = SourceInfo[];

const dir = () => abs("data", "fee_sources");

export function loadManifest(): Manifest {
  try {
    return JSON.parse(fs.readFileSync(`${dir()}/manifest.json`, "utf8")) as Manifest;
  } catch {
    throw new Error("Fee sources have not been saved yet. Run: npm run fetch:sources");
  }
}

// Which saved pages explain which fee. Only brokerage has official fact pages in this version.
const FEE_SOURCES: Record<string, string[]> = {
  // Order matters: the two cited links (D1) are the main source groww.in/pricing, then the SEBI regulator page.
  // Facts are written ONLY from these two pages, so every bullet traces to a cited link.
  brokerage: ["groww_pricing", "sebi_brokerage"],
};
const REFERENCE_FALLBACK = "sebi_investor";

export type FeeSources = {
  fee_name: string;
  facts: (SourceInfo & { text: string })[];
  links: { label: string; url: string; role: "fact" | "reference" }[]; // exactly 2, set in code (D1)
  source_case: "two_fact_sources" | "one_fact_source_plus_reference";
  checked_at: string;
};

/** Facts come only from saved text of official pages. The 2 links are chosen here, never by the LLM. */
export function feeSources(fee: string): FeeSources {
  const manifest = loadManifest();
  const wanted = FEE_SOURCES[fee];
  if (!wanted) throw new Error(`No official sources are configured for "${fee}".`);
  const byId = new Map(manifest.map((m) => [m.id, m]));
  const facts = wanted
    .map((id) => byId.get(id))
    .filter((m): m is SourceInfo => !!m && !!m.usable_as_fact && m.status === 200)
    .map((m) => ({ ...m, text: fs.readFileSync(`${dir()}/${m.id}.txt`, "utf8") }));
  if (!facts.length) throw new Error(`None of the official pages for "${fee}" are usable. Run: npm run fetch:sources`);

  // Prefer the main source (groww.in/pricing) first, then one more fact source if available.
  const two_fact = facts.length >= 2;
  const links: FeeSources["links"] = facts.slice(0, 2).map((f) => ({ label: f.label, url: f.url, role: "fact" as const }));
  let source_case: FeeSources["source_case"] = "two_fact_sources";
  if (!two_fact) {
    const ref = byId.get(REFERENCE_FALLBACK);
    if (ref) links.push({ label: `${ref.label} (Reference (regulator), not a fact source)`, url: ref.url, role: "reference" });
    source_case = "one_fact_source_plus_reference";
  }
  const checked_at = facts.map((f) => f.checked_at || "").sort().pop() || "";
  return { fee_name: fee, facts, links, source_case, checked_at };
}
