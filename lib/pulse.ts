import fs from "fs";
import { z } from "zod";
import { abs, config } from "./config";
import { llmJson } from "./llm";
import type { Insights, Pulse } from "./types";

const Shape = z.object({
  top_themes_lines: z.array(z.string()).min(1),
  key_observation: z.string().min(1),
  action_ideas: z.array(z.string()).min(1),
});

export const wordCount = (s: string) => s.replace(/[#*_`>|-]/g, " ").split(/\s+/).filter(Boolean).length;

const cap = (s: string, n: number) => {
  const w = s.trim().split(/\s+/);
  return w.length <= n ? s.trim() : w.slice(0, n).join(" ").replace(/[,;:]$/, "") + "…";
};

function render(ins: Insights, lines: string[], obs: string, actions: string[]): string {
  const stars = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);
  // "Week of" only for the 7-day window; the full window is 74 days, so it is called a "Period".
  const head = `**${ins.window === "recent" ? "Week of" : "Period"} ${ins.window_label}** · ${ins.review_count} reviews · fee issue over ${ins.fee_window_label}`;
  const quotes = ins.quotes.map((q) => `- ${stars(q.rating)} “${q.text}”`).join("\n");
  return [
    `# Weekly Product Pulse`,
    head,
    ``,
    `## Top themes`,
    lines.map((l, i) => `${i + 1}. ${l}`).join("\n"),
    ``,
    `## What users are saying`,
    quotes,
    ``,
    `## Key observation`,
    obs,
    ``,
    `## Action ideas`,
    actions.map((a, i) => `${i + 1}. ${a}`).join("\n"),
  ].join("\n");
}

/** Plain-text word count of what a reader sees (headings included). */
export const pulseWords = (md: string) => wordCount(md);

/**
 * Step 2. Fixed template. If it is over the limit the LLM is asked once to shorten it;
 * if still over, code trims the theme lines. Quotes are never changed.
 */
export async function runPulse(ins: Insights): Promise<Pulse> {
  const limit = config.outputs.pulse_max_words;
  const counts = new Map(ins.themes.map((t) => [t.name, t.count]));
  const themes = ins.top_themes.map((n) => `- ${n} (${counts.get(n) ?? 0} reviews): ${ins.themes.find((t) => t.name === n)?.description || ""}`).join("\n");
  const base = fs.readFileSync(abs("prompts", "pulse.md"), "utf8");
  const ask = (shorten: string) =>
    llmJson("You return only valid JSON.", base
      .replace("{{THEMES}}", themes)
      .replace("{{OBSERVATION}}", ins.key_observation)
      .replace("{{ACTIONS}}", ins.action_ideas.map((a) => `- ${a}`).join("\n"))
      .replace("{{SHORTEN}}", shorten), Shape);

  let out = await ask("");
  let lines = out.top_themes_lines.slice(0, 3);
  let obs = out.key_observation;
  let actions = out.action_ideas.slice(0, 3);
  let md = render(ins, lines, obs, actions);

  if (pulseWords(md) > limit) {
    out = await ask(`The previous version was ${pulseWords(md)} words. Make every line shorter so the whole pulse is under ${limit - 80} words.`);
    lines = out.top_themes_lines.slice(0, 3);
    obs = out.key_observation;
    actions = out.action_ideas.slice(0, 3);
    md = render(ins, lines, obs, actions);
  }
  // Last resort, in code: trim the theme lines, then the observation, then the actions. Quotes are untouched.
  for (const n of [18, 14, 11, 9]) {
    if (pulseWords(md) <= limit) break;
    lines = lines.map((l) => cap(l, n));
    obs = cap(obs, n * 2);
    actions = actions.map((a) => cap(a, n));
    md = render(ins, lines, obs, actions);
  }
  const sections = ["Top themes", "What users are saying", "Key observation", "Action ideas"].filter((s) => md.includes(`## ${s}`));
  return { markdown: md, words: pulseWords(md), sections, window: ins.window };
}
