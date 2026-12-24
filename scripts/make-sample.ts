export {};
/**
 * Runs one real flow against a running server, approves it, and saves the tool outputs into docs/ as the committed sample:
 *   docs/notes_snippet.md, docs/email_draft.txt, docs/email_draft.eml, docs/weekly_pulse.md, docs/sample_run.json
 * Usage: tsx scripts/make-sample.ts [baseUrl]
 * The content comes straight from the /api/approve response, the same data the UI renders. No secrets are printed or saved.
 */
import fs from "fs";

const base = process.argv.find((a) => a.startsWith("http")) || "http://localhost:3000";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

async function post(path: string, payload: unknown): Promise<J> {
  const r = await fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  const j = (await r.json().catch(() => ({}))) as J;
  if (!r.ok || j.ok === false) throw new Error(`${path} -> HTTP ${r.status}: ${j.error}`);
  return j;
}

(async () => {
  const window = "recent";
  const a = await post("/api/insights", { window });
  const b = await post("/api/pulse", { window, insights: a.insights });
  const c = await post("/api/explainer", { window, insights: a.insights });
  const prep = await post("/api/prepare", { window, insights: a.insights, pulse: b.pulse, explainer: c.explainer });
  const d = await post("/api/approve", { token: prep.token, decision: "approve", actions: prep.actions });

  const doc = d.results.find((r: J) => r.tool === "append_to_doc")?.result;
  const mail = d.results.find((r: J) => r.tool === "create_email_draft")?.result;
  if (!doc?.entry || !mail?.eml || !mail?.txt) throw new Error("approve response is missing outputs");

  fs.mkdirSync("docs", { recursive: true });
  fs.writeFileSync("docs/notes_snippet.md", doc.entry.replace(/^\s*---\s*\n/, "").trimStart());
  fs.writeFileSync("docs/email_draft.txt", mail.txt);
  fs.writeFileSync("docs/email_draft.eml", mail.eml);
  fs.writeFileSync("docs/weekly_pulse.md", b.pulse.markdown + "\n");
  fs.writeFileSync("docs/sample_run.json", JSON.stringify({
    run_at: new Date().toISOString(), window: a.insights.window_label, fee: a.insights.fee_issue.fee_name,
    pulse_words: b.pulse.words, explainer_bullets: c.explainer.bullets.length, tools: d.results.map((r: J) => `${r.tool}:${r.ok ? "ok" : "failed"}`),
  }, null, 2));
  console.log("sample saved:", ["notes_snippet.md", "email_draft.txt", "email_draft.eml", "weekly_pulse.md", "sample_run.json"].join(", "));
  console.log("pulse words:", b.pulse.words, "| bullets:", c.explainer.bullets.length, "| email To:", mail.to);
})().catch((e) => { console.error("make-sample failed:", e.message); process.exit(1); });
