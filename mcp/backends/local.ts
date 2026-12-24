import fs from "fs";
import { out, ensureDir } from "../../lib/config";
import type { AppendToDocInput, Backend, CreateEmailDraftInput } from "../tools";

const dir = () => out("05_mcp_output");

/** Writes notes_log.md / notes_log.jsonl and email_draft.eml (+ .txt). Nothing is ever sent. */
export const localBackend: Backend = {
  name: "local",

  async appendToDoc(a: AppendToDocInput) {
    ensureDir(dir());
    const entry = [
      `\n---\n`,
      `## Weekly Product Pulse · ${a.date}`,
      ``,
      `**Top themes:** ${a.top_themes.join(" · ")}`,
      ``,
      a.weekly_pulse,
      ``,
      `### Identified fee issue`,
      a.identified_fee_issue,
      ``,
      `### Fee explainer (support snippet)`,
      ...a.explanation_bullets.map((b) => `- ${b}`),
      ``,
      `**Sources:** ${a.source_links.join(" · ")}`,
      ``,
    ].join("\n");
    fs.appendFileSync(`${dir()}/notes_log.md`, entry);
    fs.appendFileSync(`${dir()}/notes_log.jsonl`, JSON.stringify({ ...a, appended_at: new Date().toISOString() }) + "\n");
    return { ok: true, backend: "local", file: "notes_log.md", entry, bytes: Buffer.byteLength(entry) };
  },

  async createEmailDraft(a: CreateEmailDraftInput) {
    ensureDir(dir());
    const stamp = new Date().toUTCString();
    // RFC 5322-ish .eml. X-Unsent: 1 makes mail clients open it as an unsent draft.
    const subject = /[^\x20-\x7e]/.test(a.subject) ? `=?UTF-8?B?${Buffer.from(a.subject, "utf8").toString("base64")}?=` : a.subject;
    const eml = [
      `X-Unsent: 1`,
      `To: ${a.to}`,
      `Subject: ${subject}`,
      `Date: ${stamp}`,
      `MIME-Version: 1.0`,
      `Content-Type: text/plain; charset=UTF-8`,
      `Content-Transfer-Encoding: 8bit`,
      ``,
      a.body.replace(/\r?\n/g, "\r\n"),
    ].join("\r\n");
    fs.writeFileSync(`${dir()}/email_draft.eml`, eml, "utf8");
    fs.writeFileSync(`${dir()}/email_draft.txt`, `DRAFT (not sent)\nTo: ${a.to}\nSubject: ${a.subject}\n\n${a.body}\n`, "utf8");
    return { ok: true, backend: "local", status: "DRAFT created, not sent", file: "email_draft.eml", to: a.to, subject: a.subject };
  },
};
