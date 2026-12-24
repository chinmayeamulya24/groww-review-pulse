export type Review = {
  review_id: string;
  date: string; // ISO
  rating: number;
  text: string;
  thumbs_up: number;
  app_version: string | null;
  source: string;
};

export type WindowKey = "recent" | "full";

export type Theme = {
  name: string;
  description: string;
  sentiment: "negative" | "mixed" | "positive";
  review_ids: string[];
  count: number;
};

export type Quote = { review_id: string; rating: number; date: string; text: string; theme: string };

export type FeeIssue = {
  fee_name: string;
  confusion: string;
  breakdown: { high_or_expensive: number; hidden_or_unexpected: number; unclear: number };
  evidence_review_ids: string[];
  mention_count: number;
  total_fee_mentions: Record<string, number>;
};

export type Insights = {
  window: WindowKey;
  window_label: string;
  fee_window_label: string;
  review_count: number;
  fee_review_count: number;
  themes: Theme[];
  top_themes: string[];
  quotes: Quote[];
  fee_issue: FeeIssue;
  key_observation: string;
  action_ideas: string[];
  evidence: Record<string, { review_id: string; rating: number; date: string; text: string }>;
  generated_at: string;
};

export type Pulse = { markdown: string; words: number; sections: string[]; window: WindowKey };

export type Explainer = {
  fee_name: string;
  bullets: string[];
  why_note: string;
  sources: { label: string; url: string; role: "fact" | "reference" }[];
  last_checked: string;
  markdown: string;
  source_case: "two_fact_sources" | "one_fact_source_plus_reference";
};

export type ToolCall =
  | { tool: "append_to_doc"; arguments: { date: string; top_themes: string[]; weekly_pulse: string; identified_fee_issue: string; explanation_bullets: string[]; source_links: string[] } }
  | { tool: "create_email_draft"; arguments: { to: string; subject: string; body: string } };
