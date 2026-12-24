"use client";

import { Download, FileText, Mail } from "lucide-react";
import { Markdown } from "./md";

export type Outputs = {
  entry: string; // appended doc entry (Markdown)
  email: { to: string; subject: string; body: string; x_unsent: string };
  eml: string;
  txt: string;
};

/** Downloads are built in the browser from the text we already have (Blob), so they never touch the server's disk. */
export function download(filename: string, text: string, mime: string) {
  const url = URL.createObjectURL(new Blob([text], { type: `${mime};charset=utf-8` }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const pill = "inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-semibold bg-peach text-[#8A4B1F]";
const dl =
  "inline-flex items-center gap-2 rounded-2xl border border-[#E2DED5] bg-white px-4 py-2.5 text-[14px] font-semibold hover:bg-[#F4F2EC] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-mint-ink/25";

/** Renders both tool outputs in full and offers the three downloads. Used for live results and for the committed sample. */
export function OutputsView({ o }: { o: Outputs }) {
  return (
    <div className="space-y-4">
      <div>
        <h3 className="mb-1 flex items-center gap-2 text-[14px] font-semibold"><FileText size={15} strokeWidth={1.75} />Doc entry appended (append_to_doc)</h3>
        <div className="max-h-[300px] overflow-auto rounded-xl border border-[#EEEBE4] bg-white p-3"><Markdown text={o.entry} /></div>
      </div>

      <div>
        <h3 className="mb-1 flex flex-wrap items-center gap-2 text-[14px] font-semibold"><Mail size={15} strokeWidth={1.75} />Email draft (create_email_draft) <span className={pill}>DRAFT — not sent</span></h3>
        <div className="rounded-xl border border-[#EEEBE4] bg-white p-3">
          <dl className="space-y-1 text-[13.5px]">
            <div className="flex gap-2"><dt className="w-20 shrink-0 text-muted">To</dt><dd>{o.email.to}</dd></div>
            <div className="flex gap-2"><dt className="w-20 shrink-0 text-muted">Subject</dt><dd className="font-medium">{o.email.subject}</dd></div>
            <div className="flex gap-2"><dt className="w-20 shrink-0 text-muted">X-Unsent</dt><dd className="font-mono text-[12.5px]">{o.email.x_unsent}</dd></div>
          </dl>
          <div className="mt-2 max-h-[260px] overflow-auto border-t border-[#EEEBE4] pt-2"><Markdown text={o.email.body} /></div>
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <button type="button" className={dl} onClick={() => download("notes_snippet.md", o.entry, "text/markdown")}><Download size={15} strokeWidth={1.75} />notes_snippet.md</button>
        <button type="button" className={dl} onClick={() => download("email_draft.txt", o.txt, "text/plain")}><Download size={15} strokeWidth={1.75} />email_draft.txt</button>
        <button type="button" className={dl} onClick={() => download("email_draft.eml", o.eml, "message/rfc822")}><Download size={15} strokeWidth={1.75} />email_draft.eml</button>
      </div>
    </div>
  );
}
