import { NextResponse } from "next/server";
import { getInsights } from "@/lib/pipeline";
import { body, fail, windowOf } from "@/lib/api";

export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const b = await body<{ window?: string; refresh?: boolean }>(req);
    const r = await getInsights(windowOf(b.window), !!b.refresh);
    return NextResponse.json({ ok: true, cached: r.cached, source: r.source, retried: r.retried, notice: r.source === "seed_fallback" ? "Gemini quota reached — showing saved results" : undefined, insights: r.value });
  } catch (e) {
    return fail(e);
  }
}
