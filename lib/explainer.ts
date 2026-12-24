import fs from "fs";
import { z } from "zod";
import { abs, config, istDate } from "./config";
import { llmJson } from "./llm";
import { feeSources } from "./feeSources";
import { FEE_LABEL } from "./prefilter";
import type { Explainer, Insights } from "./types";

export const ADVICE_RE = /\b(should|recommend\w*|best|better|avoid|we suggest|you must)\b/i;
const Shape = z.object({ bullets: z.array(z.string().min(3)).min(1) });
const wc = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

function ask(fee: string, sourceText: string, rewrite: string) {
  const t = fs.readFileSync(abs("prompts", "explainer.md"), "utf8")
    .replace(/{{FEE_NAME}}/g, FEE_LABEL[fee] || fee)
    .replace("{{MAX_BULLETS}}", String(config.outputs.explainer_max_bullets))
    .replace("{{MAX_WORDS}}", String(config.outputs.explainer_bullet_max_words))
    .replace("{{REWRITE}}", rewrite)
    .replace("{{SOURCE_TEXT}}", sourceText);
  return llmJson("You return only valid JSON. You use only the provided source text.", t, Shape);
}

/** Cuts a long source page down to the parts about the fee, so the prompt stays small. */
function relevant(text: string, fee: string, max = 7000): string {
  if (text.length <= max) return text;
  const re = new RegExp(fee === "brokerage" ? "brokerage" : fee, "ig");
  const hits: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) && hits.length < 30) hits.push(m.index);
  const spans: string[] = [];
  let last = -1;
  for (const h of hits) {
    if (h < last) continue;
    spans.push(text.slice(Math.max(0, h - 250), h + 450));
    last = h + 450;
  }
  return spans.join(" … ").slice(0, max);
}

/**
 * Step 3. The fee comes only from the insights (never picked by hand). Facts come only from the
 * saved official page text. The 2 links are chosen in code. Advice words trigger one rewrite, then deletion.
 */
export async function runExplainer(ins: Insights): Promise<Explainer> {
  const fee = ins.fee_issue.fee_name;
  const src = feeSources(fee);
  const sourceText = src.facts.map((f) => `[${f.label}]\n${relevant(f.text, fee)}`).join("\n\n");

  let bullets = (await ask(fee, sourceText, "")).bullets;
  if (bullets.some((b) => ADVICE_RE.test(b))) {
    bullets = (await ask(fee, sourceText, `Rewrite without the words should, recommend, best, better, avoid, "we suggest", "you must". Previous draft: ${JSON.stringify(bullets)}`)).bullets;
  }
  // Still has advice words after one rewrite: delete those bullets.
  bullets = bullets.filter((b) => !ADVICE_RE.test(b));
  bullets = bullets
    .map((b) => b.replace(/\s+/g, " ").trim())
    .filter((b) => wc(b) <= config.outputs.explainer_bullet_max_words + 5)
    .slice(0, config.outputs.explainer_max_bullets);
  if (!bullets.length) throw new Error("The explainer had no usable bullets after the advice and length checks.");

  const n = ins.fee_issue.mention_count;
  const confusion = ins.fee_issue.confusion || `users raise questions about ${FEE_LABEL[fee] || fee}`;
  const why_note = `Why this note: ${confusion.replace(/\.$/, "")} (seen in ${n} reviews)`;
  const last_checked = istDate(src.checked_at ? new Date(src.checked_at) : new Date());
  const md = [
    `# ${FEE_LABEL[fee] || fee}: what it is`,
    ``,
    ...bullets.map((b) => `- ${b}`),
    ``,
    why_note,
    ``,
    `Sources: ${src.links.map((l) => `[${l.label}](${l.url})`).join(" · ")}`,
    ``,
    `Last checked: ${last_checked}`,
  ].join("\n");
  return { fee_name: fee, bullets, why_note, sources: src.links, last_checked, markdown: md, source_case: src.source_case };
}
