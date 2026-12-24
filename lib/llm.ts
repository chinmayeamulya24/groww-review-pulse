import { z } from "zod";
import { config } from "./config";

export class LlmError extends Error {
  constructor(message: string, public kind: "config" | "http" | "refusal" | "json" = "http") {
    super(message);
  }
}

type Provider = "gemini" | "groq" | "openai" | "anthropic" | "mistral";
const provider = (): Provider => (process.env.LLM_PROVIDER || "gemini") as Provider;
const model = () => process.env.LLM_MODEL || "gemini-3.5-flash";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Test hook: tests replace the transport so no real LLM is called. */
type Transport = (system: string, user: string) => Promise<string>;
let override: Transport | null = null;
export function setLlmTransport(t: Transport | null) { override = t; }

function key(name: string): string {
  const v = process.env[name];
  if (!v) throw new LlmError(`${name} is not set. Add it to .env.local (or Vercel env vars).`, "config");
  return v;
}

async function post(url: string, headers: Record<string, string>, body: unknown): Promise<unknown> {
  // 429 / 5xx: back off 1 s, then 3 s, then fail.
  const waits = [1000, 3000];
  for (let attempt = 0; ; attempt++) {
    let res: Response | null = null;
    try {
      res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(40000) });
    } catch (e) {
      if (attempt >= waits.length) throw new LlmError(`LLM network error: ${(e as Error).message}`);
      await sleep(waits[attempt]);
      continue;
    }
    if (res.ok) return res.json();
    if ((res.status === 429 || res.status >= 500) && attempt < waits.length) { await sleep(waits[attempt]); continue; }
    throw new LlmError(`LLM request failed with HTTP ${res.status}${res.status === 429 || res.status >= 500 ? " (busy, try again shortly)" : ""}.`);
  }
}

async function callProvider(system: string, user: string): Promise<string> {
  if (override) return override(system, user);
  const t = config.llm.temperature;
  const max = config.llm.max_tokens;
  switch (provider()) {
    case "gemini": {
      const d = (await post(
        `https://generativelanguage.googleapis.com/v1beta/models/${model()}:generateContent`,
        { "x-goog-api-key": key("GEMINI_API_KEY") },
        {
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          // thinkingBudget 0: this model's hidden "thinking" tokens otherwise eat the output budget
          // and the JSON reply gets cut off (finishReason MAX_TOKENS). Our tasks are extraction, not reasoning.
          generationConfig: { temperature: t, maxOutputTokens: max, responseMimeType: "application/json", thinkingConfig: { thinkingBudget: 0 } },
        },
      )) as { candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[]; promptFeedback?: { blockReason?: string } };
      if (d.promptFeedback?.blockReason) throw new LlmError(`The model refused the request (${d.promptFeedback.blockReason}).`, "refusal");
      const parts = d.candidates?.[0]?.content?.parts || [];
      const text = parts.map((p) => p.text || "").join("");
      if (!text) throw new LlmError(`The model returned no text (${d.candidates?.[0]?.finishReason || "unknown"}).`, "refusal");
      return text;
    }
    case "groq":
    case "openai":
    case "mistral": {
      const cfg = {
        groq: ["https://api.groq.com/openai/v1/chat/completions", "GROQ_API_KEY"],
        openai: ["https://api.openai.com/v1/chat/completions", "OPENAI_API_KEY"],
        mistral: ["https://api.mistral.ai/v1/chat/completions", "MISTRAL_API_KEY"],
      }[provider() as "groq" | "openai" | "mistral"];
      const d = (await post(cfg[0], { Authorization: `Bearer ${key(cfg[1])}` }, {
        model: model(), temperature: t, max_tokens: max, response_format: { type: "json_object" },
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
      })) as { choices?: { message?: { content?: string } }[] };
      const text = d.choices?.[0]?.message?.content || "";
      if (!text) throw new LlmError("The model returned no text.", "refusal");
      return text;
    }
    case "anthropic": {
      const d = (await post("https://api.anthropic.com/v1/messages", { "x-api-key": key("ANTHROPIC_API_KEY"), "anthropic-version": "2023-06-01" }, {
        model: model(), temperature: t, max_tokens: max, system, messages: [{ role: "user", content: user }],
      })) as { content?: { text?: string }[] };
      const text = d.content?.map((c) => c.text || "").join("") || "";
      if (!text) throw new LlmError("The model returned no text.", "refusal");
      return text;
    }
    default:
      throw new LlmError(`Unknown LLM_PROVIDER "${provider()}".`, "config");
  }
}

/** Strips <think> blocks and code fences, then parses the first JSON object. */
export function extractJson(raw: string): unknown {
  let s = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  s = s.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  const a = s.indexOf("{");
  const b = s.lastIndexOf("}");
  if (a < 0 || b <= a) throw new Error("no JSON object found");
  return JSON.parse(s.slice(a, b + 1));
}

/**
 * Calls the LLM and validates the reply with zod.
 * Malformed or invalid JSON is retried once with "return valid JSON only"; after that it fails cleanly.
 */
export async function llmJson<T>(system: string, user: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>): Promise<T> {
  let lastProblem = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const prompt = attempt === 0 ? user : `${user}\n\nYour previous reply was invalid (${lastProblem}). Return valid JSON only, matching the requested shape exactly.`;
    const raw = await callProvider(system, prompt);
    try {
      const parsed = schema.safeParse(extractJson(raw));
      if (parsed.success) return parsed.data;
      lastProblem = parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    } catch (e) {
      lastProblem = (e as Error).message;
    }
  }
  throw new LlmError(`The model did not return valid JSON after a retry (${lastProblem}).`, "json");
}
