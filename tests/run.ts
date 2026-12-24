/**
 * Acceptance tests T1–T12. Run with:  npm test
 * T1–T5 and T11 use the REAL Gemini output (cached after the first run). T6–T10 use stubs/mocks and a temp folder,
 * so they never touch your real outputs. On a corporate SSL proxy run with NODE_OPTIONS=--use-system-ca.
 */
import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
import fs from "fs";
import os from "os";
import path from "path";
import { execSync } from "child_process";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { config } from "../lib/config";
import { loadReviews } from "../lib/reviews";
import { FEE_REGEX } from "../lib/prefilter";
import { HINGLISH_RE, isEligibleQuote, isFaithfulQuote } from "../lib/eligibility";
import { getExplainer, getInsights, getPulse, gatherForApproval } from "../lib/pipeline";
import { validateInsights, validateExplainer, validatePulse } from "../lib/validate";
import { runExplainer, ADVICE_RE } from "../lib/explainer";
import { llmJson, LlmError, setLlmTransport } from "../lib/llm";
import { loadManifest } from "../lib/feeSources";
import { buildActions, decide, prepare, ApprovalError } from "../lib/approval";
import { listTools, runToolCallsOn } from "../mcp/client";
import { scan } from "../scripts/leak-check";
import type { ToolCall } from "../lib/types";

type Row = { id: string; name: string; ok: boolean; detail: string };
const results: Row[] = [];
async function t(id: string, name: string, fn: () => Promise<string> | string) {
  try {
    const detail = await fn();
    results.push({ id, name, ok: true, detail: detail || "ok" });
  } catch (e) {
    results.push({ id, name, ok: false, detail: (e as Error).message.slice(0, 160) });
  }
}
function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}
async function status(p: Promise<unknown>): Promise<number> {
  try { await p; return 200; } catch (e) { return e instanceof ApprovalError ? e.status : 500; }
}

(async () => {
  const { rows } = loadReviews();
  const byId = new Map(rows.map((r) => [r.review_id, r]));
  const real = await getInsights("recent");
  const ins = real.value;

  // ---------- T1–T5: real output ----------
  await t("T1", "5 or fewer themes, exactly 3 top themes", () => {
    validateInsights(ins); // also re-checks IDs, counts, quotes, fee evidence against the CSV
    assert(ins.themes.length >= 1 && ins.themes.length <= 5, `themes=${ins.themes.length}`);
    assert(ins.top_themes.length === 3, `top=${ins.top_themes.length}`);
    return `${ins.themes.length} themes, top 3 = ${ins.top_themes.length}`;
  });

  await t("T2", "3 quotes, exact CSV text, eligible, no Hinglish", () => {
    assert(ins.quotes.length === 3, `quotes=${ins.quotes.length}`);
    for (const q of ins.quotes) {
      const r = byId.get(q.review_id);
      assert(r, "quote review not in CSV");
      assert(isFaithfulQuote(q.text, r.text), `quote not faithful: ${q.review_id.slice(0, 8)}`);
      assert(isEligibleQuote(r), `quote review not eligible: ${q.review_id.slice(0, 8)}`);
      assert(!HINGLISH_RE.test(q.text.replace(/…$/, "")), `Hinglish marker in quote ${q.review_id.slice(0, 8)}`);
    }
    return "3/3 verbatim, eligible, no Hinglish";
  });

  await t("T3", "fee issue: >=3 evidence IDs, in CSV, match fee regex (M3)", () => {
    const f = ins.fee_issue;
    assert(new Set(f.evidence_review_ids).size >= 3, `evidence=${f.evidence_review_ids.length}`);
    for (const id of f.evidence_review_ids) {
      const r = byId.get(id);
      assert(r, `evidence id missing from CSV: ${id}`);
      assert(FEE_REGEX[f.fee_name].test(r.text), `evidence does not mention ${f.fee_name}: ${id.slice(0, 8)}`);
    }
    const top = Object.entries(f.total_fee_mentions).filter(([k]) => k !== "hidden_or_deducted" && k !== "any_fee_or_charge").sort((a, b) => b[1] - a[1])[0];
    assert(top[0] === f.fee_name, `top specific fee is ${top[0]}, not ${f.fee_name}`);
    return `${f.fee_name}: ${f.evidence_review_ids.length} evidence, ${f.mention_count} mentions`;
  });

  const pulse = (await getPulse("recent")).value;
  await t("T4", "pulse <=250 words, 4 sections, header names both windows", () => {
    validatePulse(pulse, ins);
    assert(pulse.words <= 250, `words=${pulse.words}`);
    for (const s of ["Top themes", "What users are saying", "Key observation", "Action ideas"]) assert(pulse.markdown.includes(`## ${s}`), `missing ${s}`);
    assert(/Week of .*\(7 days\)/.test(pulse.markdown) && /fee issue over full 73-day window/.test(pulse.markdown), "header does not name both windows");
    return `${pulse.words} words, ${pulse.sections.length} sections`;
  });

  const ex = (await getExplainer("recent")).value;
  await t("T5", "explainer <=6 bullets, D1 links, Last checked, no advice", () => {
    validateExplainer(ex, ins);
    assert(ex.bullets.length >= 1 && ex.bullets.length <= 6, `bullets=${ex.bullets.length}`);
    assert(ex.sources.length === 2, `links=${ex.sources.length}`);
    const man = loadManifest();
    for (const s of ex.sources) {
      const m = man.find((x) => x.url === s.url);
      assert(m && m.status === 200, `link not an HTTP-200 saved source: ${s.url}`);
      assert(s.role === "fact" ? m.usable_as_fact : true, "fact link without brokerage text");
    }
    assert(ex.sources[0].url === "https://groww.in/pricing", "main source must be groww.in/pricing");
    assert(new URL(ex.sources[1].url).host.endsWith("sebi.gov.in"), "second link must be the SEBI regulator page (D1)");
    assert(/Last checked: \d{4}-\d{2}-\d{2}/.test(ex.markdown), "no Last checked line");
    assert(!ex.bullets.some((b) => ADVICE_RE.test(b)), "advice word present");
    for (const b of ex.bullets) assert(b.split(/\s+/).length <= config.outputs.explainer_bullet_max_words + 5, "bullet too long");
    return `${ex.bullets.length} bullets, links: ${ex.sources.map((s) => new URL(s.url).host).join(" + ")}`;
  });

  // ---------- T6: advice words trigger a rewrite, then deletion ----------
  const cleanBullets = ["Groww charges a brokerage fee for executing your trades.", "For equity trading the fee is ₹20 or 0.1% of the trade value, whichever is lower."];
  await t("T6", "advice word -> rewrite once; still advice -> bullet deleted", async () => {
    let calls = 0;
    setLlmTransport(async (_s, user) => {
      calls++;
      const rewrite = /Rewrite without the words/.test(user);
      return JSON.stringify({ bullets: rewrite ? cleanBullets : [...cleanBullets, "You should avoid high brokerage and pick the best plan."] });
    });
    const a = await runExplainer(ins);
    assert(calls === 2, `expected 2 LLM calls (draft + one rewrite), got ${calls}`);
    assert(!a.bullets.some((b) => ADVICE_RE.test(b)), "advice survived the rewrite");
    assert(a.bullets.length === 2, `bullets=${a.bullets.length}`);

    calls = 0;
    setLlmTransport(async () => { calls++; return JSON.stringify({ bullets: [...cleanBullets, "We suggest the best option for you."] }); });
    const b = await runExplainer(ins);
    setLlmTransport(null);
    assert(calls === 2, `expected exactly one rewrite, got ${calls} calls`);
    assert(b.bullets.length === 2 && !b.bullets.some((x) => ADVICE_RE.test(x)), "advice bullet was not deleted");
    return "rewritten once; stubborn advice bullet deleted";
  });

  // ---------- T7: malformed JSON ----------
  await t("T7", "malformed JSON retried once, then succeeds or fails cleanly", async () => {
    const S = z.object({ ok: z.boolean() });
    let calls = 0;
    setLlmTransport(async () => { calls++; return calls === 1 ? "Sure! here is {not json" : '```json\n{"ok": true}\n```'; });
    const v = await llmJson("s", "u", S);
    assert(v.ok && calls === 2, `success path calls=${calls}`);
    calls = 0;
    setLlmTransport(async () => { calls++; return "still not json"; });
    let err: unknown;
    try { await llmJson("s", "u", S); } catch (e) { err = e; }
    setLlmTransport(null);
    assert(err instanceof LlmError && err.kind === "json", "expected a clean LlmError(json)");
    assert(calls === 2, `failure path should stop after 1 retry, calls=${calls}`);
    return "1 retry then ok; 1 retry then clean error";
  });

  // ---------- T8–T10: gate + MCP, in a temp folder ----------
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pulse-test-"));
  process.env.OUT_DIR = tmp;
  const fresh = async () => {
    const g = await gatherForApproval("recent", { insights: ins, pulse, explainer: ex });
    const actions = buildActions(g.ins, g.pulse, g.explainer);
    return prepare(actions); // { token, expires_at, actions }
  };
  const mcpDir = path.join(tmp, "05_mcp_output");
  const entries = () => (fs.existsSync(path.join(mcpDir, "notes_log.md")) ? (fs.readFileSync(path.join(mcpDir, "notes_log.md"), "utf8").match(/## Weekly Product Pulse/g) || []).length : 0);

  await t("T8", "gate: bad / tampered / expired / reused token -> 403; double approve runs once", async () => {
    const a = await fresh();
    assert((await status(decide("bad.token.value", "approve", a.actions))) === 403, "bad token not 403");
    assert((await status(decide(a.token.replace(/.$/, (c) => (c === "0" ? "1" : "0")), "approve", a.actions))) === 403, "altered signature not 403");
    const tampered = JSON.parse(JSON.stringify(a.actions)) as ToolCall[];
    (tampered[1].arguments as { to: string }).to = "attacker@example.com";
    assert((await status(decide(a.token, "approve", tampered))) === 403, "tampered actions not 403");
    assert(entries() === 0 && !fs.existsSync(path.join(mcpDir, "email_draft.eml")), "something ran before approval");

    config.approval.token_ttl_minutes = -1; // token born already expired
    const old = await fresh();
    config.approval.token_ttl_minutes = 15;
    assert((await status(decide(old.token, "approve", old.actions))) === 403, "expired token not 403");

    const b = await fresh();
    const [r1, r2] = await Promise.all([status(decide(b.token, "approve", b.actions)), status(decide(b.token, "approve", b.actions))]);
    assert([r1, r2].filter((s) => s === 200).length === 1 && [r1, r2].includes(403), `double click: ${r1}/${r2}`);
    assert(entries() === 1, `doc entries after double approve = ${entries()}`);
    assert((await status(decide(b.token, "approve", b.actions))) === 403, "reused token not 403");
    return "bad, altered, tampered, expired, reused = 403; double approve ran tools once";
  });

  await t("T9", "reject writes nothing; approve writes both; email has X-Unsent: 1", async () => {
    fs.rmSync(mcpDir, { recursive: true, force: true });
    const a = await fresh();
    const rej = await decide(a.token, "reject", a.actions);
    assert(rej.decision === "reject" && !rej.results, "reject ran something");
    assert(!fs.existsSync(path.join(mcpDir, "notes_log.md")) && !fs.existsSync(path.join(mcpDir, "email_draft.eml")), "reject wrote files");
    const log = fs.readFileSync(path.join(tmp, "04_approval", "approval_log.jsonl"), "utf8");
    assert(/"event":"rejected"/.test(log), "rejection not logged");

    const b = await fresh();
    const ap = await decide(b.token, "approve", b.actions);
    assert(ap.results?.length === 2 && ap.results.every((r) => r.ok), "approve did not run both tools");
    assert(fs.existsSync(path.join(mcpDir, "notes_log.md")) && fs.existsSync(path.join(mcpDir, "email_draft.eml")), "files missing after approve");
    const eml = fs.readFileSync(path.join(mcpDir, "email_draft.eml"), "utf8");
    assert(/^X-Unsent: 1\r?\n/.test(eml), "missing X-Unsent: 1");
    assert(!/^(Bcc|Cc):/m.test(eml), "unexpected extra recipients");
    return "reject: 0 files + logged; approve: notes_log.md + email_draft.eml (X-Unsent: 1)";
  });

  await t("T9b", "approve response carries full outputs and works with NO disk (cold instance)", async () => {
    // Point the output folder at a path that cannot be created: a file where the folder should be.
    const blocker = path.join(tmp, "blocker");
    fs.writeFileSync(blocker, "x");
    process.env.OUT_DIR = path.join(blocker, "sub");
    const a = await fresh();
    const r = await decide(a.token, "approve", a.actions);
    process.env.OUT_DIR = tmp;
    const doc = r.results?.find((x) => x.tool === "append_to_doc")?.result as { entry?: string; written_to_disk?: boolean } | undefined;
    const mail = r.results?.find((x) => x.tool === "create_email_draft")?.result as { to?: string; subject?: string; body?: string; x_unsent?: string; eml?: string; txt?: string; written_to_disk?: boolean } | undefined;
    assert(r.results?.length === 2 && r.results.every((x) => x.ok), "tools should still succeed when the disk is unwritable");
    assert(doc?.written_to_disk === false && mail?.written_to_disk === false, "test did not simulate an unwritable disk");
    assert(doc?.entry && /## Weekly Product Pulse/.test(doc.entry) && /### Fee explainer/.test(doc.entry), "doc entry markdown missing from the response");
    assert(mail?.to && mail.subject && mail.body && mail.x_unsent === "1", "email To/Subject/Body/X-Unsent missing from the response");
    assert(mail.eml && /^X-Unsent: 1/.test(mail.eml) && mail.txt && /X-Unsent: 1/.test(mail.txt), "eml/txt missing from the response");
    assert(mail.body.includes("--- Reusable support snippet ---"), "email body is missing the support snippet");
    return "no disk: both outputs fully returned in the response (entry, To, Subject, Body, X-Unsent, eml, txt)";
  });

  await t("T10", "tools = exactly {append_to_doc, create_email_draft}; mock Zapier never gets a send call", async () => {
    const names = await listTools();
    assert(JSON.stringify(names) === JSON.stringify(["append_to_doc", "create_email_draft"]), `tools=${names.join(",")}`);

    // A mock "Zapier" MCP server that DOES offer a send tool. Our client must never call it.
    const calls: string[] = [];
    const mock = new McpServer({ name: "mock-zapier", version: "1" });
    const echo = (n: string) => async () => { calls.push(n); return { content: [{ type: "text" as const, text: JSON.stringify({ ok: true }) }] }; };
    mock.tool("append_to_doc", "x", { date: z.string(), top_themes: z.array(z.string()), weekly_pulse: z.string(), identified_fee_issue: z.string(), explanation_bullets: z.array(z.string()), source_links: z.array(z.string()) }, echo("append_to_doc"));
    mock.tool("create_email_draft", "x", { to: z.string(), subject: z.string(), body: z.string() }, echo("create_email_draft"));
    mock.tool("gmail_send_email", "x", { to: z.string() }, echo("gmail_send_email"));
    const client = new Client({ name: "t", version: "1" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([mock.connect(a), client.connect(b)]);
    const offered = (await client.listTools()).tools.map((x) => x.name);
    assert(offered.includes("gmail_send_email"), "mock should offer a send tool");

    const g = await gatherForApproval("recent", { insights: ins, pulse, explainer: ex });
    const good = buildActions(g.ins, g.pulse, g.explainer);
    const res = await runToolCallsOn(client, good);
    assert(res.length === 2 && res.every((r) => r.ok), "good calls should run");
    const sneaky = await runToolCallsOn(client, [{ tool: "gmail_send_email", arguments: { to: "x@y.z" } } as unknown as ToolCall]);
    assert(!sneaky[0].ok && /not allowed/.test(sneaky[0].error || ""), "send tool was not refused");
    assert(!calls.includes("gmail_send_email"), "SEND TOOL WAS CALLED");
    assert(!fs.readFileSync(path.join(__dirname, "..", "mcp", "tools.ts"), "utf8").match(/name:\s*"[a-z_]*send[a-z_]*"/i), "a send tool is defined in mcp/tools.ts");
    return `local tools OK; mock offered ${offered.length} tools, send called ${calls.filter((c) => c.includes("send")).length}x`;
  });

  // ---------- T11: timing on cached runs ----------
  delete process.env.OUT_DIR;
  await t("T11", "each cached step < 60 s", async () => {
    const times: Record<string, number> = {};
    for (const [k, fn] of [["insights", () => getInsights("recent")], ["pulse", () => getPulse("recent")], ["explainer", () => getExplainer("recent")]] as const) {
      const t0 = Date.now();
      const r = await fn();
      times[k] = (Date.now() - t0) / 1000;
      assert(r.cached, `${k} was not served from cache`);
      assert(times[k] < 60, `${k} took ${times[k]}s`);
    }
    return Object.entries(times).map(([k, v]) => `${k} ${v.toFixed(2)}s`).join(", ");
  });

  // ---------- T12: key-leak grep over everything git would commit ----------
  await t("T12", "key-leak grep finds nothing", () => {
    const files = execSync("git ls-files --cached --others --exclude-standard", { encoding: "utf8" }).split(/\r?\n/).filter(Boolean);
    const hits = scan(files);
    assert(hits.length === 0, `${hits.length} leak(s): ` + hits.map((h) => `${h.what} in ${h.file}`).join("; "));
    assert(!files.some((f) => /(^|\/)\.env\.local$/.test(f)), ".env.local would be committed");
    return `${files.length} files scanned, 0 leaks, .env.local excluded`;
  });

  fs.rmSync(tmp, { recursive: true, force: true });

  const w = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s.padEnd(n));
  console.log("\n" + "ID".padEnd(4) + " " + "RESULT".padEnd(6) + " " + w("TEST", 62) + " DETAIL");
  console.log("-".repeat(150));
  for (const r of results) console.log(`${r.id.padEnd(4)} ${(r.ok ? "PASS" : "FAIL").padEnd(6)} ${w(r.name, 62)} ${r.detail}`);
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error("test runner crashed:", e); process.exit(1); });
