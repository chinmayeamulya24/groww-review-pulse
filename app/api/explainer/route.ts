import { NextResponse } from "next/server";
import { getExplainer } from "@/lib/pipeline";
import { body, fail, windowOf } from "@/lib/api";
import type { Insights } from "@/lib/types";

export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const b = await body<{ window?: string; refresh?: boolean; insights?: Insights }>(req);
    const r = await getExplainer(windowOf(b.window), !!b.refresh, b.insights);
    return NextResponse.json({ ok: true, cached: r.cached, explainer: r.value });
  } catch (e) {
    return fail(e);
  }
}
