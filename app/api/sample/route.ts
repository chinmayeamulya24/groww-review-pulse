import { NextResponse } from "next/server";
import fs from "fs";
import { abs } from "@/lib/config";

/** The last committed approved run (docs/notes_snippet.md, email_draft.txt, email_draft.eml), for reviewers who haven't approved yet. */
export async function GET() {
  const read = (f: string) => { try { return fs.readFileSync(abs("docs", f), "utf8"); } catch { return null; } };
  const notes = read("notes_snippet.md");
  const txt = read("email_draft.txt");
  const eml = read("email_draft.eml");
  if (!notes || !txt || !eml) return NextResponse.json({ ok: false, error: "No committed sample run found." }, { status: 404 });
  const meta = (() => { try { return JSON.parse(read("sample_run.json") || "{}"); } catch { return {}; } })();
  const header = (name: string) => (eml.match(new RegExp(`^${name}:\\s*(.*)$`, "mi")) || [])[1]?.trim() || "";
  const bodyText = txt.split(/\r?\n\r?\n/).slice(1).join("\n\n").trim();
  const subjectLine = (txt.match(/^Subject:\s*(.*)$/m) || [])[1] || "";
  return NextResponse.json({
    ok: true,
    sample: true,
    meta,
    notes_markdown: notes,
    email: { to: header("To"), subject: subjectLine, body: bodyText, x_unsent: header("X-Unsent") },
    eml,
    txt,
  });
}
