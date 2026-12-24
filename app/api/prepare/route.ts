import { NextResponse } from "next/server";
import { gatherForApproval } from "@/lib/pipeline";
import { buildActions, prepare } from "@/lib/approval";
import { pickBackend } from "@/mcp/server";
import { body, fail, windowOf } from "@/lib/api";
import type { Explainer, Insights, Pulse } from "@/lib/types";

export const maxDuration = 60;

/** Builds the 2 tool calls and a signed, single-use token. NO tool runs here. */
export async function POST(req: Request) {
  try {
    const b = await body<{ window?: string; insights?: Insights; pulse?: Pulse; explainer?: Explainer }>(req);
    const { ins, pulse, explainer } = await gatherForApproval(windowOf(b.window), b);
    const actions = buildActions(ins, pulse, explainer);
    const { token, expires_at } = prepare(actions);
    return NextResponse.json({ ok: true, token, expires_at, backend: pickBackend().name, actions });
  } catch (err) {
    return fail(err);
  }
}
