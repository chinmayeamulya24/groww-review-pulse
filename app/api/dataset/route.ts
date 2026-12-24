import { NextResponse } from "next/server";
import { profile, loadReviews } from "@/lib/reviews";
import { feeCounts } from "@/lib/prefilter";
import { fail } from "@/lib/api";

export const maxDuration = 60;

export async function GET() {
  try {
    const { rows } = loadReviews();
    const sample = [...rows].sort((a, b) => b.thumbs_up - a.thumbs_up).slice(0, 50).map((r) => ({
      review_id: r.review_id, date: r.date.slice(0, 10), rating: r.rating, text: r.text, thumbs_up: r.thumbs_up,
    }));
    return NextResponse.json({ ok: true, profile: profile(), fee_mentions: feeCounts(rows), sample });
  } catch (e) {
    return fail(e);
  }
}
