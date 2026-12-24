import { NextResponse } from "next/server";
import { decide, readLog } from "@/lib/approval";
import { body, fail } from "@/lib/api";
import type { ToolCall } from "@/lib/types";

export const maxDuration = 60;

/**
 * Verifies the signed token (403 if wrong, expired, tampered or already used), then approves or rejects.
 * The response carries the FULL content of each tool's output (doc entry as Markdown; email To/Subject/Body/X-Unsent
 * plus the raw .eml), so the UI can render it and build downloads from the response, with no dependence on the disk.
 */
export async function POST(req: Request) {
  try {
    const b = await body<{ token?: string; decision?: string; actions?: ToolCall[] }>(req);
    if (b.decision !== "approve" && b.decision !== "reject") {
      return NextResponse.json({ ok: false, error: 'decision must be "approve" or "reject".' }, { status: 400 });
    }
    const r = await decide(String(b.token || ""), b.decision, b.actions);
    return NextResponse.json({ ok: true, ...r, log: readLog().slice(-8) });
  } catch (e) {
    return fail(e);
  }
}
