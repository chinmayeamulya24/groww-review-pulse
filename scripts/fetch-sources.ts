export {};
/**
 * Saves the official brokerage pages as plain text into data/fee_sources/ (D1).
 * Each page must return HTTP 200 and contain the word "brokerage" to be a FACT source.
 * Run once; the saved text is committed so the app never needs the live pages.
 * Run with:  NODE_OPTIONS=--use-system-ca npm run fetch:sources   (corporate SSL proxies)
 */
import fs from "fs";
import path from "path";

type Src = { id: string; url: string; label: string; role: "fact" | "reference" };
const SOURCES: Src[] = [
  { id: "groww_pricing", url: "https://groww.in/pricing", label: "Groww pricing", role: "fact" },
  { id: "groww_help_fees", url: "https://groww.in/help/stocks/sx-pricing/what-fees-does-groww-charge--78", label: "Groww Help: What fees does Groww charge?", role: "fact" },
  { id: "sebi_brokerage", url: "https://www.sebi.gov.in/sebi_data/commondocs/ar97983i_h.html", label: "SEBI: brokerage up to 2.5% of contract value", role: "fact" },
  { id: "sebi_investor", url: "https://investor.sebi.gov.in/", label: "SEBI Investor portal", role: "reference" },
];

const strip = (h: string) =>
  h
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#8377;/g, "₹")
    .replace(/&#x27;|&#39;|&rsquo;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#\d+;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

async function get(url: string) {
  for (let i = 1; i <= 3; i++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(45000) });
      return { status: r.status, text: strip(await r.text()) };
    } catch (e) {
      if (i === 3) throw e;
      await new Promise((r) => setTimeout(r, 1500 * i));
    }
  }
  throw new Error("unreachable");
}

(async () => {
  const out = "data/fee_sources";
  fs.mkdirSync(out, { recursive: true });
  const manifest: Record<string, unknown>[] = [];
  const checked = new Date().toISOString();
  for (const s of SOURCES) {
    try {
      const { status, text } = await get(s.url);
      const mentions = (text.match(/brokerage/gi) || []).length;
      const ok = status === 200 && text.length > 500;
      const usableAsFact = ok && mentions > 0 && s.role === "fact";
      if (ok) fs.writeFileSync(path.join(out, `${s.id}.txt`), text);
      manifest.push({ ...s, status, chars: text.length, brokerage_mentions: mentions, usable_as_fact: usableAsFact, saved: ok, checked_at: checked });
      console.log(`${String(status)} ${s.id.padEnd(16)} chars=${String(text.length).padStart(6)} brokerage x${mentions} fact=${usableAsFact}`);
    } catch (e) {
      manifest.push({ ...s, status: 0, error: (e as Error).message, usable_as_fact: false, saved: false, checked_at: checked });
      console.log(`FAIL ${s.id}: ${(e as Error).message}`);
    }
  }
  fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
  const facts = manifest.filter((m) => m.usable_as_fact).length;
  console.log(`\n${facts} fact source(s) saved.`);
  if (facts < 1) process.exit(1);
})();
