import fs from "fs";
import crypto from "crypto";
import { config, ensureDir, istDate, out } from "./config";
import { runToolCalls, type ToolResult } from "../mcp/client";
import type { Backend } from "../mcp/tools";
import type { Explainer, Insights, Pulse, ToolCall } from "./types";

const dir = () => out("04_approval");
const pendingPath = () => `${dir()}/pending_actions.json`;
const usedPath = () => `${dir()}/used_tokens.json`;
const logPath = () => `${dir()}/approval_log.jsonl`;

type Pending = { nonce: string; expires_at: number; actions: ToolCall[]; token: string };

const secret = () => {
  const s = process.env.APPROVAL_SECRET;
  if (!s || s.length < 32) throw new ApprovalError("APPROVAL_SECRET must be set to a random string of 32+ characters.", 500);
  return s;
};

export class ApprovalError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

/** Stable JSON so the same actions always hash the same way. */
function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canon(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v);
}

const sign = (actions: ToolCall[], nonce: string, expires_at: number) =>
  crypto.createHmac("sha256", secret()).update(`${canon(actions)}|${nonce}|${expires_at}`).digest("hex");

export function logDecision(entry: Record<string, unknown>) {
  ensureDir(dir());
  fs.appendFileSync(logPath(), JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n");
}

export function readLog(): Record<string, unknown>[] {
  try {
    return fs.readFileSync(logPath(), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}

export function buildActions(ins: Insights, pulse: Pulse, ex: Explainer): ToolCall[] {
  const date = istDate();
  const fee = ex.fee_name[0].toUpperCase() + ex.fee_name.slice(1);
  const subject = config.email.subject_template.replace("{fee_name}", fee).replace("{date}", date);
  const body = [pulse.markdown, "", "--- Reusable support snippet ---", "", ex.markdown].join("\n");
  return [
    {
      tool: "append_to_doc",
      arguments: {
        date,
        top_themes: ins.top_themes,
        weekly_pulse: pulse.markdown,
        identified_fee_issue: `${fee}: ${ins.fee_issue.confusion} (${ins.fee_issue.mention_count} mentions in the full window; ${ins.fee_issue.breakdown.high_or_expensive} say it is high, ${ins.fee_issue.breakdown.hidden_or_unexpected} say hidden or unexpected, ${ins.fee_issue.breakdown.unclear} say unclear)`,
        explanation_bullets: ex.bullets,
        source_links: ex.sources.map((s) => s.url),
      },
    },
    { tool: "create_email_draft", arguments: { to: process.env.EMAIL_TO || "", subject, body } },
  ];
}

/** Stores the pending actions and returns a token. NO tool runs here. */
export function prepare(actions: ToolCall[]) {
  const email = actions.find((a) => a.tool === "create_email_draft");
  if (!email || !email.arguments.to) throw new ApprovalError("EMAIL_TO is not set. Add it to .env.local (or Vercel env vars).", 500);
  const nonce = crypto.randomBytes(12).toString("hex");
  const expires_at = Date.now() + config.approval.token_ttl_minutes * 60_000;
  const token = `${nonce}.${expires_at}.${sign(actions, nonce, expires_at)}`;
  ensureDir(dir());
  const p: Pending = { nonce, expires_at, actions, token };
  fs.writeFileSync(pendingPath(), JSON.stringify(p, null, 2));
  logDecision({ event: "prepared", nonce, tools: actions.map((a) => a.tool) });
  return { token, expires_at, actions };
}

const readUsed = (): string[] => {
  try { return JSON.parse(fs.readFileSync(usedPath(), "utf8")); } catch { return []; }
};

function verify(token: string): Pending {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new ApprovalError("Invalid approval token.", 403);
  const [nonce, exp, sig] = parts;
  let pending: Pending;
  try { pending = JSON.parse(fs.readFileSync(pendingPath(), "utf8")); } catch { throw new ApprovalError("No pending actions to approve.", 403); }
  const expires_at = Number(exp);
  const good = sign(pending.actions, nonce, expires_at);
  const a = Buffer.from(sig), b = Buffer.from(good);
  const sigOk = a.length === b.length && crypto.timingSafeEqual(a, b);
  // The token must match the stored actions: if the actions changed after the preview, the signature fails.
  if (!sigOk || pending.nonce !== nonce || pending.expires_at !== expires_at) throw new ApprovalError("Invalid approval token (the actions may have changed).", 403);
  if (Date.now() > expires_at) throw new ApprovalError("Approval token expired. Please prepare the actions again.", 403);
  if (readUsed().includes(nonce)) throw new ApprovalError("This approval token has already been used.", 403);
  return pending;
}

export type Decision = { decision: "approve" | "reject"; results?: ToolResult[]; message: string };

/** Approve runs both tools once. Reject only logs. The token is burned BEFORE any tool runs. */
export async function decide(token: string, decision: "approve" | "reject", backend?: Backend): Promise<Decision> {
  const pending = verify(token);
  ensureDir(dir());
  // Burn the token first, so a double click or a retry can never run the actions twice.
  fs.writeFileSync(usedPath(), JSON.stringify([...readUsed(), pending.nonce]));
  if (decision === "reject") {
    logDecision({ event: "rejected", nonce: pending.nonce });
    return { decision, message: "Rejected. Nothing was logged or drafted." };
  }
  logDecision({ event: "approved", nonce: pending.nonce, tools: pending.actions.map((a) => a.tool) });
  const results = await runToolCalls(pending.actions, backend);
  logDecision({ event: "executed", nonce: pending.nonce, results: results.map((r) => ({ tool: r.tool, ok: r.ok, error: r.error })) });
  const ok = results.length === pending.actions.length && results.every((r) => r.ok);
  return { decision, results, message: ok ? "Done. The doc entry was added and the email draft was created (not sent)." : "Some actions failed. See the results below." };
}

export function readPending(): Pending | null {
  try { return JSON.parse(fs.readFileSync(pendingPath(), "utf8")); } catch { return null; }
}
