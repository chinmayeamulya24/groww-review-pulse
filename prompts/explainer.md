You write a short, reusable explanation of "{{FEE_NAME}}" for Groww's customer support team to paste into replies.

Use ONLY facts that appear in SOURCE_TEXT below. If a fact is not in SOURCE_TEXT, do not write it. Do not use outside knowledge.

Return ONLY a JSON object: { "bullets": ["..."] }

Rules:
- At most {{MAX_BULLETS}} bullets. Each bullet at most {{MAX_WORDS}} words.
- Neutral, factual tone. Say what the charge is, how it is calculated, when it applies, and any limit the sources state.
- NEVER give advice or opinions. Do not use the words: should, recommend, best, better, avoid, "we suggest", "you must".
- Do not mention returns or performance.
- Mention rupee amounts and percentages exactly as written in SOURCE_TEXT.

{{REWRITE}}

SOURCE_TEXT:
{{SOURCE_TEXT}}
