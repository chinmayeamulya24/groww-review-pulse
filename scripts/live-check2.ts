export {};
/**
 * Live check after the saved-results change. Uses AT MOST 3 Gemini calls (one "Re-run (ignore cache)" of the 3 steps).
 *  1. Wait until the deployment serves the new code (the dataset route returns the new "74 days" label).
 *  2. Cold run from seeds: insights, pulse, explainer for BOTH windows. Each must say source "seed" and take < 5 s.
 *  3. Prepare, Reject, then Approve (no model calls).
 *  4. ONE "Re-run (ignore cache)" of the 7-day window (refresh: true). Gemini may answer (fresh) or hit the quota
 *     (seed_fallback with the notice). Either is a pass; an error is a fail.
 * Usage: tsx scripts/live-check2.ts https://your-app.vercel.app
 */
const base = (process.argv.find((a) => a.startsWith("http")) || "").replace(/\/$/, "");
if (!base) { console.error("pass the live URL"); process.exit(1); }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
const rows: { step: string; ok: boolean; detail: string }[] = [];
const log = (step: string, ok: boolean, detail: string) => { rows.push({ step, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"} | ${step} | ${detail}`); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function req(path: string, payload?: unknown): Promise<{ status: number; secs: number; j: J }> {
  const t0 = Date.now();
  const r = await fetch(base + path, payload === undefined ? { cache: "no-store" } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  const raw = await r.text();
  let j: J = {};
  try { j = JSON.parse(raw); } catch { /* not JSON */ }
  return { status: r.status, secs: (Date.now() - t0) / 1000, j };
}

(async () => {
  // 1) wait for the new deployment
  let label = "";
  for (let i = 0; i < 40; i++) {
    const d = await req(`/api/dataset?t=${Date.now()}`);
    label = d.j.profile?.windows?.full?.label || "";
    if (/74 days/.test(label)) break;
    await sleep(15000);
  }
  log("New deployment is live", /74 days/.test(label), `full window label: "${label}"`);
  const ds = await req("/api/dataset");
  log("7-day count", ds.j.profile?.windows?.recent?.rows === 123, `recent: "${ds.j.profile?.windows?.recent?.label}", ${ds.j.profile?.windows?.recent?.rows} reviews`);

  // 2) cold run from seeds, both windows
  const keep: Record<string, J> = {};
  for (const w of ["recent", "full"]) {
    const a = await req("/api/insights", { window: w });
    log(`Cold run ${w}: insights`, a.status === 200 && a.j.source === "seed" && a.secs < 5, `${a.secs.toFixed(2)}s, source=${a.j.source}${a.j.ok === false ? ", " + a.j.error : ""}`);
    if (!a.j.insights) continue;
    const b = await req("/api/pulse", { window: w, insights: a.j.insights });
    log(`Cold run ${w}: pulse`, b.status === 200 && b.j.source === "seed" && b.secs < 5, `${b.secs.toFixed(2)}s, source=${b.j.source}, ${b.j.pulse?.words} words, header: ${(b.j.pulse?.markdown || "").split("\n")[1] || b.j.error}`);
    const c = await req("/api/explainer", { window: w, insights: a.j.insights });
    log(`Cold run ${w}: explainer`, c.status === 200 && c.j.source === "seed" && c.secs < 5, `${c.secs.toFixed(2)}s, source=${c.j.source}, ${c.j.explainer?.bullets?.length} bullets`);
    keep[w] = { insights: a.j.insights, pulse: b.j.pulse, explainer: c.j.explainer };
  }

  // 3) approval flow on the 7-day results (no model calls)
  const full = { window: "recent", ...keep.recent };
  const p1 = await req("/api/prepare", full);
  log("Prepare", p1.status === 200 && p1.j.actions?.length === 2, `${p1.secs.toFixed(2)}s, tools=${(p1.j.actions || []).map((x: J) => x.tool).join(",")}${p1.j.ok === false ? ", " + p1.j.error : ""}`);
  const rj = await req("/api/approve", { token: p1.j.token, decision: "reject", actions: p1.j.actions });
  log("Reject", rj.status === 200 && rj.j.decision === "reject" && !rj.j.results, `"${rj.j.message || rj.j.error}"`);
  const p2 = await req("/api/prepare", full);
  const ap = await req("/api/approve", { token: p2.j.token, decision: "approve", actions: p2.j.actions });
  const mail = ap.j.results?.find((r: J) => r.tool === "create_email_draft")?.result;
  log("Approve", ap.status === 200 && ap.j.results?.every((r: J) => r.ok) && mail?.x_unsent === "1", `"${ap.j.message || ap.j.error}", X-Unsent=${mail?.x_unsent}`);
  const again = await req("/api/approve", { token: p2.j.token, decision: "approve", actions: p2.j.actions });
  log("Replay approved token", again.status === 403, `HTTP ${again.status}`);
  const sm = await req("/api/sample");
  log("Committed sample run", sm.status === 200 && /74-day window/.test(sm.j.notes_markdown || ""), `HTTP ${sm.status}, header says 74-day: ${/74-day window/.test(sm.j.notes_markdown || "")}`);

  // 4) ONE "Re-run (ignore cache)" of the 7-day window
  const r1 = await req("/api/insights", { window: "recent", refresh: true });
  const ok1 = r1.status === 200 && (r1.j.source === "fresh" || r1.j.source === "seed_fallback");
  log("Re-run (ignore cache): insights", ok1, `${r1.secs.toFixed(1)}s, source=${r1.j.source}${r1.j.notice ? `, notice="${r1.j.notice}"` : ""}${r1.j.ok === false ? ", " + r1.j.error : ""}`);
  if (r1.j.insights) {
    const r2 = await req("/api/pulse", { window: "recent", refresh: true, insights: r1.j.insights });
    log("Re-run (ignore cache): pulse", r2.status === 200 && ["fresh", "seed_fallback"].includes(r2.j.source), `${r2.secs.toFixed(1)}s, source=${r2.j.source}${r2.j.notice ? `, notice="${r2.j.notice}"` : ""}${r2.j.ok === false ? ", " + r2.j.error : ""}`);
    const r3 = await req("/api/explainer", { window: "recent", refresh: true, insights: r1.j.insights });
    log("Re-run (ignore cache): explainer", r3.status === 200 && ["fresh", "seed_fallback"].includes(r3.j.source), `${r3.secs.toFixed(1)}s, source=${r3.j.source}${r3.j.notice ? `, notice="${r3.j.notice}"` : ""}${r3.j.ok === false ? ", " + r3.j.error : ""}`);
  }

  const failed = rows.filter((r) => !r.ok).length;
  console.log(`\n${rows.length - failed}/${rows.length} live checks passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error("live check crashed:", e.message); process.exit(1); });
