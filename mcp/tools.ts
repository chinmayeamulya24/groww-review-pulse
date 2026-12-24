import { z } from "zod";

/** The ONLY two tools. There is deliberately no send tool anywhere in this project. */
export const TOOL_NAMES = ["append_to_doc", "create_email_draft"] as const;

export const AppendToDocArgs = z.object({
  date: z.string(),
  top_themes: z.array(z.string()),
  weekly_pulse: z.string(),
  identified_fee_issue: z.string(),
  explanation_bullets: z.array(z.string()),
  source_links: z.array(z.string()),
});

export const CreateEmailDraftArgs = z.object({
  to: z.string().min(3),
  subject: z.string().min(3),
  body: z.string().min(1),
});

export type AppendToDocInput = z.infer<typeof AppendToDocArgs>;
export type CreateEmailDraftInput = z.infer<typeof CreateEmailDraftArgs>;

export const TOOL_SPECS = [
  {
    name: "append_to_doc",
    description: "Append the weekly pulse and fee explainer as a new dated entry to the notes log (local file). Does not send anything.",
    shape: AppendToDocArgs.shape,
  },
  {
    name: "create_email_draft",
    description: "Create an email DRAFT file (X-Unsent: 1). This never sends an email.",
    shape: CreateEmailDraftArgs.shape,
  },
] as const;

/** What a backend must implement. A backend has no way to send mail. */
export interface Backend {
  name: string;
  appendToDoc(a: AppendToDocInput): Promise<Record<string, unknown>>;
  createEmailDraft(a: CreateEmailDraftInput): Promise<Record<string, unknown>>;
}
