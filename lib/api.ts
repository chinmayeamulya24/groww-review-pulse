import { NextResponse } from "next/server";
import { LlmError } from "./llm";
import { ApprovalError } from "./approval";
import { ValidationError } from "./validate";
import type { WindowKey } from "./types";

export const windowOf = (v: unknown): WindowKey => (v === "full" ? "full" : "recent");

/** One place that turns errors into clear JSON for the UI. Never returns partial results as complete. */
export function fail(e: unknown) {
  if (e instanceof ApprovalError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
  if (e instanceof ValidationError) return NextResponse.json({ ok: false, error: `Rejected: ${e.message}` }, { status: 422 });
  if (e instanceof LlmError) return NextResponse.json({ ok: false, error: e.message, kind: e.kind }, { status: e.kind === "config" ? 500 : 502 });
  return NextResponse.json({ ok: false, error: (e as Error).message || "Something went wrong." }, { status: 500 });
}

export async function body<T = Record<string, unknown>>(req: Request): Promise<T> {
  return (await req.json().catch(() => ({}))) as T;
}
