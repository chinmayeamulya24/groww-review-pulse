import { NextResponse } from "next/server";
import fs from "fs";
import { decide, readLog } from "@/lib/approval";
import { out } from "@/lib/config";
import { body, fail } from "@/lib/api";

export const maxDuration = 60;

/** Verifies the token (403 if wrong, expired or already used), then approves or rejects. */
export async function POST(req: Request) {
  try {
    const b = await body<{ token?: string; decision?: string }>(req);
    if (b.decision !== "approve" && b.decision !== "reject") {
      return NextResponse.json({ ok: false, error: 'decision must be "approve" or "reject".' }, { status: 400 });
    }
    const r = await decide(String(b.token || ""), b.decision);
    return NextResponse.json({ ok: true, ...r, log: readLog().slice(-8) });
  } catch (e) {
    return fail(e);
  }
}

/** Download of the two local MCP outputs (also lets the UI show what was written). */
export async function GET(req: Request) {
  const f = new URL(req.url).searchParams.get("file");
  const allowed: Record<string, [string, string]> = {
    "notes_log.md": ["text/markdown", "05_mcp_output/notes_log.md"],
    "email_draft.eml": ["message/rfc822", "05_mcp_output/email_draft.eml"],
  };
  const hit = f ? allowed[f] : undefined;
  if (!hit) return NextResponse.json({ ok: false, error: "Unknown file." }, { status: 404 });
  try {
    const data = fs.readFileSync(out(hit[1]));
    return new NextResponse(data, { headers: { "Content-Type": `${hit[0]}; charset=utf-8`, "Content-Disposition": `attachment; filename="${f}"` } });
  } catch {
    return NextResponse.json({ ok: false, error: "Nothing has been written yet. Approve first." }, { status: 404 });
  }
}
