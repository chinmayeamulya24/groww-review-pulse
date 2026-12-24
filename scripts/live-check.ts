export {};
/**
 * Live smoke test with NO stored session (same as a fresh private window): runs the whole flow against a deployed URL,
 * including Reject (one token) then Approve (a second token) and a replayed token.
 * Usage: tsx scripts/live-check.ts https://your-app.vercel.app
 * Prints no secrets.
 */
const base = (process.argv.find((a) => a.startsWith("http")) || "").replace(/\/$/, "");
if (!base) { console.error("pass the live URL"); process.exit(1); }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
const rows: { step: string; ok: boolean; detail: string }[] = [];
const log = (step: string, ok: boolean, detail: string) => { rows.push({ step, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"}  ${step.padEnd(34)} ${detail}`); };

async function req(path: string, payload?: unknown): Promise<{ status: number; secs: number; j: J; raw: string }> {
  const t0 = Date.now();
  const r = await fetch(base + path, payload === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  const raw = await r.text();
  let j: J = {};
  try { j = JSON.parse(raw); } catch { /* not JSON */ }
  return { status: r.status, secs: (Date.now() - t0) / 1000, j, raw };
}

(async () => {
  const home = await fetch(base + "/");
  const html = await home.text();
  log("page loads", home.status === 200 && /Groww Review Pulse/.test(html), `HTTP ${home.status}, title ${/Groww Review Pulse/.test(html) ? "found" : "missing"}, banner ${/Nothing is logged or drafted until you approve/.test(html) ? "present" : "missing"}`);

  const ds = await req("/api/dataset");
  log("GET /api/dataset", ds.status === 200 && ds.j.profile?.rows === 1374, `HTTP ${ds.status}, rows=${ds.j.profile?.rows}, sample=${ds.j.sample?.length}`);

  const sm = await req("/api/sample");
  log("GET /api/sample (committed run)", sm.status === 200 && !!sm.j.notes_markdown && sm.j.email?.x_unsent === "1", `HTTP ${sm.status}, X-Unsent=${sm.j.email?.x_unsent}, notes=${sm.j.notes_markdown?.length ?? 0} chars`);

  const a = await req("/api/insights", { window: "recent" });
  const ins = a.j.insights;
  log("POST /api/insights", a.status === 200 && !!ins, `HTTP ${a.status}, ${a.secs.toFixed(1)}s${a.j.ok === false ? ", " + a.j.error : `, ${ins.themes.length} themes, top ${ins.top_themes.length}, ${ins.quotes.length} quotes, fee=${ins.fee_issue.fee_name} (${ins.fee_issue.evidence_review_ids.length} evidence)`}`);
  if (!ins) return summary();

  const b = await req("/api/pulse", { window: "recent", insights: ins });
  log("POST /api/pulse", b.status === 200 && b.j.pulse?.words <= 250, `HTTP ${b.status}, ${b.secs.toFixed(1)}s${b.j.ok === false ? ", " + b.j.error : `, ${b.j.pulse.words} words, ${b.j.pulse.sections.length} sections`}`);
  const c = await req("/api/explainer", { window: "recent", insights: ins });
  log("POST /api/explainer", c.status === 200 && c.j.explainer?.bullets.length <= 6, `HTTP ${c.status}, ${c.secs.toFixed(1)}s${c.j.ok === false ? ", " + c.j.error : `, ${c.j.explainer.bullets.length} bullets, ${c.j.explainer.sources.length} links, ${c.j.explainer.last_checked}`}`);
  if (!b.j.pulse || !c.j.explainer) return summary();

  const full = { window: "recent", insights: ins, pulse: b.j.pulse, explainer: c.j.explainer };

  // ---- Reject (token 1) ----
  const p1 = await req("/api/prepare", full);
  log("POST /api/prepare (for Reject)", p1.status === 200 && p1.j.actions?.length === 2, `HTTP ${p1.status}, tools=${(p1.j.actions || []).map((x: J) => x.tool).join(",")}, backend=${p1.j.backend}${p1.j.ok === false ? ", " + p1.j.error : ""}`);
  const rj = await req("/api/approve", { token: p1.j.token, decision: "reject", actions: p1.j.actions });
  log("Reject", rj.status === 200 && rj.j.decision === "reject" && !rj.j.results, `HTTP ${rj.status}, "${rj.j.message || rj.j.error}", tool results: ${rj.j.results ? "PRESENT (bad)" : "none"}`);
  const rj2 = await req("/api/approve", { token: p1.j.token, decision: "approve", actions: p1.j.actions });
  log("Approve after Reject (same token)", rj2.status === 403, `HTTP ${rj2.status}, ${rj2.j.error}`);

  // ---- Approve (token 2) ----
  const p2 = await req("/api/prepare", full);
  log("POST /api/prepare (for Approve)", p2.status === 200, `HTTP ${p2.status}`);
  const ap = await req("/api/approve", { token: p2.j.token, decision: "approve", actions: p2.j.actions });
  const doc = ap.j.results?.find((r: J) => r.tool === "append_to_doc")?.result;
  const mail = ap.j.results?.find((r: J) => r.tool === "create_email_draft")?.result;
  log("Approve", ap.status === 200 && ap.j.results?.length === 2 && ap.j.results.every((r: J) => r.ok), `HTTP ${ap.status}, ${ap.secs.toFixed(1)}s, "${ap.j.message || ap.j.error}"`);
  log("Approve returns doc entry (Markdown)", !!doc?.entry && /## Weekly Product Pulse/.test(doc.entry) && /### Fee explainer/.test(doc.entry), `${doc?.entry?.length ?? 0} chars`);
  log("Approve returns email To/Subject/Body", !!mail?.to && !!mail?.subject && !!mail?.body && mail?.x_unsent === "1", `to=${mail?.to ? "set" : "MISSING"}, subject="${(mail?.subject || "").slice(0, 60)}", X-Unsent=${mail?.x_unsent}, body=${mail?.body?.length ?? 0} chars`);
  log("Approve returns .eml and .txt", /^X-Unsent: 1/.test(mail?.eml || "") && /X-Unsent: 1/.test(mail?.txt || ""), `eml ${mail?.eml?.length ?? 0} chars, txt ${mail?.txt?.length ?? 0} chars, written_to_disk=${mail?.written_to_disk}`);
  const again = await req("/api/approve", { token: p2.j.token, decision: "approve", actions: p2.j.actions });
  log("Replay approved token", again.status === 403, `HTTP ${again.status}, ${again.j.error}`);

  // ---- Gate checks ----
  const bad = await req("/api/approve", { token: "bad.token.value", decision: "approve", actions: p2.j.actions });
  log("Bad token", bad.status === 403, `HTTP ${bad.status}`);
  const p3 = await req("/api/prepare", full);
  const tampered = JSON.parse(JSON.stringify(p3.j.actions));
  tampered[1].arguments.to = "attacker@example.com";
  const tp = await req("/api/approve", { token: p3.j.token, decision: "approve", actions: tampered });
  log("Tampered actions", tp.status === 403, `HTTP ${tp.status}, ${tp.j.error}`);

  // ---- Full window ----
  const f = await req("/api/insights", { window: "full" });
  log("POST /api/insights (full 74 days)", f.status === 200 && !!f.j.insights, `HTTP ${f.status}, ${f.secs.toFixed(1)}s${f.j.insights ? `, ${f.j.insights.review_count} reviews, ${f.j.insights.themes.length} themes` : ", " + f.j.error}`);
  summary();

  function summary() {
    const failed = rows.filter((r) => !r.ok).length;
    console.log(`\n${rows.length - failed}/${rows.length} live checks passed`);
    process.exit(failed ? 1 : 0);
  }
})().catch((e) => { console.error("live check crashed:", e.message); process.exit(1); });
