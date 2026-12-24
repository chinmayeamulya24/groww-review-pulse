export {};
/**
 * Runs the whole flow against a running server and prints a compact summary.
 * Usage: tsx scripts/demo.ts [baseUrl] [recent|full] [--approve|--reject] [--fresh]
 * Prints no secrets. Reads nothing from .env.local.
 */
const args = process.argv.slice(2);
const base = args.find((a) => a.startsWith("http")) || "http://localhost:3000";
const win = args.includes("full") ? "full" : "recent";
const refresh = args.includes("--fresh");
const mode = args.includes("--approve") ? "approve" : args.includes("--reject") ? "reject" : "";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
async function post(path: string, payload: unknown) {
  const t0 = Date.now();
  const r = await fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  const j = (await r.json().catch(() => ({}))) as J;
  return { status: r.status, secs: (Date.now() - t0) / 1000, j };
}

(async () => {
  // Same hand-off the page does: each step's result goes to the next step.
  const a = await post("/api/insights", { window: win, refresh });
  console.log(`insights   HTTP ${a.status}  ${a.secs.toFixed(1)}s  cached=${a.j.cached ?? "-"}${a.j.ok === false ? "  ERROR: " + a.j.error : ""}`);
  if (!a.j.ok) process.exit(1);
  const i = a.j.insights;
  const b = await post("/api/pulse", { window: win, refresh, insights: i });
  console.log(`pulse      HTTP ${b.status}  ${b.secs.toFixed(1)}s  cached=${b.j.cached ?? "-"}${b.j.ok === false ? "  ERROR: " + b.j.error : ""}`);
  if (!b.j.ok) process.exit(1);
  const c = await post("/api/explainer", { window: win, refresh, insights: i });
  console.log(`explainer  HTTP ${c.status}  ${c.secs.toFixed(1)}s  cached=${c.j.cached ?? "-"}${c.j.ok === false ? "  ERROR: " + c.j.error : ""}`);
  if (!c.j.ok) process.exit(1);
  const p = b.j.pulse, e = c.j.explainer;

  console.log(`\nwindow: ${i.window_label} · ${i.review_count} reviews`);
  console.log(`themes (${i.themes.length}): ` + i.themes.map((t: J) => `${t.name} [${t.count}]`).join(" | "));
  console.log(`top: ${i.top_themes.join(" | ")}`);
  console.log(`fee: ${i.fee_issue.fee_name} · ${i.fee_issue.mention_count} mentions · evidence ${i.fee_issue.evidence_review_ids.length} · breakdown ${JSON.stringify(i.fee_issue.breakdown)}`);
  console.log(`confusion: ${i.fee_issue.confusion}`);
  i.quotes.forEach((q: J, n: number) => console.log(`quote ${n + 1} [${q.rating}★ ${q.review_id.slice(0, 8)}]: ${q.text}`));
  console.log(`\npulse words: ${p.words} · sections: ${p.sections.join(", ")}`);
  console.log(`explainer bullets: ${e.bullets.length} · last checked ${e.last_checked} · case ${e.source_case}`);
  e.bullets.forEach((x: string) => console.log(`  - ${x}`));

  const prep = await post("/api/prepare", { window: win, insights: i, pulse: p, explainer: e });
  console.log(`\nprepare HTTP ${prep.status} ${prep.secs.toFixed(1)}s ${prep.j.ok === false ? "ERROR: " + prep.j.error : `tools=${(prep.j.actions || []).map((x: J) => x.tool).join(",")} backend=${prep.j.backend}`}`);
  if (mode && prep.j.token) {
    const d = await post("/api/approve", { token: prep.j.token, decision: mode, actions: prep.j.actions });
    console.log(`${mode} HTTP ${d.status}: ${d.j.message || d.j.error}`);
    for (const r of d.j.results || []) console.log(`  ${r.tool}: ${r.ok ? "ok" : "FAILED " + r.error}`);
    if (mode === "approve") {
      const again = await post("/api/approve", { token: prep.j.token, decision: mode, actions: prep.j.actions });
      console.log(`second approve with the same token -> HTTP ${again.status}: ${again.j.error}`);
    }
  }
})().catch((e) => { console.error("demo failed:", e.message); process.exit(1); });
