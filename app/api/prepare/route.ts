import { NextResponse } from "next/server";
import { getPulse, getExplainer } from "@/lib/pipeline";
import { buildActions, prepare } from "@/lib/approval";
import { pickBackend } from "@/mcp/server";
import { body, fail, windowOf } from "@/lib/api";

export const maxDuration = 60;

/** Builds the 2 tool calls and a single-use token. NO tool runs here. */
export async function POST(req: Request) {
  try {
    const b = await body<{ window?: string }>(req);
    const w = windowOf(b.window);
    const p = await getPulse(w);
    const e = await getExplainer(w);
    const actions = buildActions(p.insights, p.value, e.value);
    const { token, expires_at } = prepare(actions);
    return NextResponse.json({ ok: true, token, expires_at, backend: pickBackend().name, actions });
  } catch (err) {
    return fail(err);
  }
}
