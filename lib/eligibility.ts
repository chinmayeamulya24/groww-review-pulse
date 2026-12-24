import { config } from "./config";
import type { Review } from "./types";

// Hinglish markers (D3). Whole-word, case-insensitive.
export const HINGLISH_RE = /\b(hai|nahi|nahin|nhi|kya|bhai|kar|karo|ho|hota|ke|ka|ki|lekin|acche|accha|bahut|bhot|paisa|paise|mera|mere|aap|abhi|wala|raha|rahi|toh|bhi)\b/i;
const PROFANITY_RE = /\b(fuck\w*|shit\w*|bastard|bitch\w*|asshole|scam+er|chor|chutiya\w*|madarchod|bc|mc|bsdk|idiot\w*|stupid|fraudster)\b/i;
const NAME_RE = /\b(mr|mrs|ms|miss|sir|madam|mam|ma'am)\.?\s+[A-Z][a-z]+/;
const SPELLED_DIGITS = "zero|one|two|three|four|five|six|seven|eight|nine|oh";
const SPELLED_PHONE_RE = new RegExp(`\\b(?:(?:${SPELLED_DIGITS})[\\s,-]+){5,}(?:${SPELLED_DIGITS})\\b`, "i");

const words = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;

export function isEligibleQuote(r: Review): boolean {
  const n = words(r.text);
  if (n < config.analysis.quote_min_words || n > config.analysis.quote_max_words) return false;
  if (HINGLISH_RE.test(r.text)) return false;
  if (PROFANITY_RE.test(r.text)) return false;
  if (NAME_RE.test(r.text)) return false;
  if (SPELLED_PHONE_RE.test(r.text)) return false;
  if (/\[redacted\]/i.test(r.text)) return false;
  return true;
}

/** Trim to at most 2 sentences, at a sentence boundary, adding an ellipsis if trimmed. */
export function trimQuote(text: string): string {
  const t = text.replace(/\s+/g, " ").trim();
  const sentences = t.match(/[^.!?]+(?:[.!?]+|$)/g)?.map((s) => s.trim()).filter(Boolean) || [t];
  if (sentences.length <= 2) return t;
  const kept = sentences.slice(0, 2).join(" ");
  const rest = t.slice(kept.length).trim();
  // Only add the ellipsis when something meaningful was cut (more than a couple of words).
  return rest.split(/\s+/).length > 2 ? kept + " …" : t;
}

/** Is `quote` exactly the review text, or a sentence-trimmed prefix of it? (used by tests T2) */
export function isFaithfulQuote(quote: string, reviewText: string): boolean {
  const norm = (s: string) => s.replace(/\s+/g, " ").replace(/\s*…$/, "").trim();
  const q = norm(quote);
  const t = norm(reviewText);
  return q.length > 0 && t.startsWith(q);
}
