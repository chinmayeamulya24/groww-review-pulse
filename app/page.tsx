"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle, BarChart3, CheckCircle2, ChevronDown, ChevronRight, Clock, FileText, Link2, Loader2,
  Mail, MessageSquareQuote, PlayCircle, RefreshCcw, ShieldCheck, Star, ThumbsUp, XCircle,
} from "lucide-react";
import { Markdown } from "./md";
import { OutputsView, type Outputs } from "./outputs";

type Win = "recent" | "full";
type Ev = { review_id: string; rating: number; date: string; text: string };
type Insights = {
  window: Win; window_label: string; fee_window_label: string; review_count: number; fee_review_count: number;
  themes: { name: string; description: string; sentiment: string; review_ids: string[]; count: number }[];
  top_themes: string[];
  quotes: { review_id: string; rating: number; date: string; text: string; theme: string }[];
  fee_issue: {
    fee_name: string; confusion: string; mention_count: number; evidence_review_ids: string[];
    breakdown: { high_or_expensive: number; hidden_or_unexpected: number; unclear: number };
    total_fee_mentions: Record<string, number>;
  };
  key_observation: string; action_ideas: string[]; evidence: Record<string, Ev>;
};
type Pulse = { markdown: string; words: number; sections: string[] };
type Explainer = { fee_name: string; bullets: string[]; markdown: string; last_checked: string; sources: { label: string; url: string; role: string }[]; source_case: string };
type Dataset = {
  profile: { rows: number; date_range: string[]; rating_split: Record<string, number>; avg_rating: number; windows: Record<Win, { label: string; rows: number }> };
  fee_mentions: Record<string, number>;
  sample: { review_id: string; date: string; rating: number; text: string; thumbs_up: number }[];
};
type Action = { tool: string; arguments: Record<string, unknown> };
type Prepared = { token: string; expires_at: number; backend: string; actions: Action[] };
type Result = { tool: string; ok: boolean; result: Record<string, unknown> | null; error?: string };
type Approved = { decision: string; message: string; results?: Result[]; log?: Record<string, unknown>[] };
type Sample = { meta?: { run_at?: string; window?: string }; notes_markdown: string; email: Outputs["email"]; eml: string; txt: string };

const TABS = ["Reviews", "Insights", "Weekly pulse", "Fee explainer", "Approval"] as const;
type Tab = (typeof TABS)[number];

class BusyError extends Error {}

async function call<T>(url: string, payload?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, payload === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  } catch {
    throw new BusyError("Could not reach the server.");
  }
  const j = await res.json().catch(() => ({ ok: false, error: `Unexpected response (HTTP ${res.status}).` }));
  if (!res.ok || j.ok === false) {
    // 429 / 5xx / 504 (function timeout) or a "busy" error from the model: worth one more try.
    const busy = j.kind === "busy" || res.status === 429 || res.status === 504 || res.status === 503;
    if (busy) throw new BusyError(j.error || "Gemini is busy.");
    throw new Error(j.error || `Request failed (HTTP ${res.status}).`);
  }
  return j as T;
}

/** Retries ONCE when the step failed because Gemini was busy, and tells the user while it waits. */
async function callWithRetry<T>(url: string, payload: unknown, onBusy: () => void): Promise<T> {
  try {
    return await call<T>(url, payload);
  } catch (e) {
    if (!(e instanceof BusyError)) throw e;
    onBusy();
    await new Promise((r) => setTimeout(r, 4000));
    return await call<T>(url, payload);
  }
}

const Stars = ({ n }: { n: number }) => (
  <span className="inline-flex items-center gap-0.5 text-[#B7791F]" aria-label={`${n} stars`}>
    {[1, 2, 3, 4, 5].map((i) => <Star key={i} size={12} strokeWidth={1.75} fill={i <= n ? "currentColor" : "none"} />)}
  </span>
);
const Badge = ({ children, tone = "mint" }: { children: React.ReactNode; tone?: "mint" | "sky" | "peach" | "lav" }) => {
  const c = { mint: "bg-mint/70 text-mint-ink", sky: "bg-sky text-[#1E4F73]", peach: "bg-peach text-[#8A4B1F]", lav: "bg-lavender text-[#4B3F8F]" }[tone];
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${c}`}>{children}</span>;
};
const Card = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => (
  <section className={`rounded-2xl border border-[#E6E3DC] bg-white/80 p-5 shadow-[0_1px_3px_rgba(43,45,51,0.05)] ${className}`}>{children}</section>
);
const Btn = ({ children, onClick, disabled, kind = "primary", type = "button" }: { children: React.ReactNode; onClick?: () => void; disabled?: boolean; kind?: "primary" | "ghost" | "danger"; type?: "button" | "submit" }) => {
  const k = {
    primary: "bg-mint text-mint-ink hover:bg-[#AEDFC9]",
    ghost: "border border-[#E2DED5] bg-white text-ink hover:bg-[#F4F2EC]",
    danger: "border border-[#EDB9BE] bg-rose text-[#7A2A33] hover:bg-[#F2C8CC]",
  }[kind];
  return (
    <button type={type} onClick={onClick} disabled={disabled}
      className={`inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-[14px] font-semibold transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-mint-ink/25 disabled:cursor-not-allowed disabled:opacity-55 ${k}`}>
      {children}
    </button>
  );
};
const Loading = ({ text }: { text: string }) => (
  <div className="flex items-center gap-3 rounded-2xl border border-[#E6E3DC] bg-white/80 p-5" role="status">
    <span className="flex gap-1.5" aria-hidden><span className="dot h-2 w-2 rounded-full bg-mint-ink/70" /><span className="dot h-2 w-2 rounded-full bg-mint-ink/70" /><span className="dot h-2 w-2 rounded-full bg-mint-ink/70" /></span>
    <span className="text-[14px] text-muted">{text}</span>
  </div>
);
const ErrorBox = ({ text }: { text: string }) => (
  <div className="flex gap-3 rounded-2xl border border-[#EDB9BE] bg-rose p-4 text-[14px] text-[#7A2A33]" role="alert">
    <AlertTriangle size={18} strokeWidth={1.75} className="mt-0.5 shrink-0" aria-hidden /><span>{text}</span>
  </div>
);
const Empty = ({ text }: { text: string }) => <div className="rounded-2xl border border-dashed border-[#E2DED5] p-8 text-center text-[14px] text-muted">{text}</div>;

function ReviewRow({ r }: { r: Ev }) {
  return (
    <div className="rounded-xl border border-[#EEEBE4] bg-white p-3">
      <div className="mb-1 flex flex-wrap items-center gap-2 text-[12px] text-muted"><Stars n={r.rating} /><span>{r.date}</span><span className="font-mono text-[11px]">{r.review_id.slice(0, 8)}</span></div>
      <p className="text-[14px] leading-relaxed">{r.text}</p>
    </div>
  );
}

export default function Home() {
  const [tab, setTab] = useState<Tab>("Reviews");
  const [win, setWin] = useState<Win>("recent");
  const [data, setData] = useState<Dataset | null>(null);
  const [ins, setIns] = useState<Insights | null>(null);
  const [pulse, setPulse] = useState<Pulse | null>(null);
  const [exp, setExp] = useState<Explainer | null>(null);
  const [prep, setPrep] = useState<Prepared | null>(null);
  const [done, setDone] = useState<Approved | null>(null);
  const [sample, setSample] = useState<Sample | null>(null);
  const [sampleErr, setSampleErr] = useState("");
  const [busy, setBusy] = useState<string>("");
  const [err, setErr] = useState<string>("");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [secs, setSecs] = useState<number | null>(null);
  const [steps, setSteps] = useState<{ name: string; secs: number; source: string }[]>([]);
  const [notice, setNotice] = useState("");

  useEffect(() => { call<Dataset>("/api/dataset").then(setData).catch((e) => setErr(e.message)); }, []);

  const run = useCallback(async (refresh: boolean) => {
    setErr(""); setNotice(""); setPulse(null); setExp(null); setPrep(null); setDone(null); setIns(null); setSteps([]);
    const t0 = Date.now();
    const times: { name: string; secs: number; source: string }[] = [];
    const timed = async <T extends { source?: string; retried?: boolean }>(name: string, label: string, url: string, payload: unknown): Promise<T> => {
      const t = Date.now();
      setBusy(label);
      const r = await callWithRetry<T>(url, payload, () => setBusy("Gemini is busy, retrying…"));
      if (r.source === "seed_fallback") setNotice("Gemini quota reached — showing saved results");
      times.push({ name, secs: Math.round((Date.now() - t) / 100) / 10, source: r.source === "seed_fallback" ? "seed_fallback" : r.retried ? "retried" : r.source || "" });
      setSteps([...times]);
      return r;
    };
    try {
      const a = await timed<{ insights: Insights; source?: string }>("Insights", "Reading reviews and grouping themes…", "/api/insights", { window: win, refresh });
      setIns(a.insights); setTab("Insights");
      const b = await timed<{ pulse: Pulse; source?: string }>("Pulse", "Writing the weekly pulse…", "/api/pulse", { window: win, refresh, insights: a.insights });
      setPulse(b.pulse);
      const c = await timed<{ explainer: Explainer; source?: string }>("Explainer", "Writing the fee explainer from official pages…", "/api/explainer", { window: win, refresh, insights: a.insights });
      setExp(c.explainer);
      setBusy("Preparing the actions for approval…");
      const t = Date.now();
      const d = await call<Prepared>("/api/prepare", { window: win, insights: a.insights, pulse: b.pulse, explainer: c.explainer });
      times.push({ name: "Prepare", secs: Math.round((Date.now() - t) / 100) / 10, source: "" });
      setSteps([...times]);
      setPrep(d);
      setSecs(Math.round((Date.now() - t0) / 100) / 10);
    } catch (e) {
      const m = (e as Error).message || "";
      setErr(/quota/i.test(m) ? "Gemini quota reached, and there is no saved result for this run. Click “Run analysis” (not Re-run) to see the saved results." : e instanceof BusyError ? "Gemini is still busy after one retry. Please click Run analysis again in a moment." : m);
    } finally {
      setBusy("");
    }
  }, [win]);

  const decide = async (decision: "approve" | "reject") => {
    if (!prep) return;
    setErr(""); setBusy(decision === "approve" ? "Running the approved actions…" : "Rejecting…");
    try {
      const r = await call<Approved>("/api/approve", { token: prep.token, decision, actions: prep.actions });
      setDone(r);
      setPrep(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const docRes = done?.results?.find((r) => r.tool === "append_to_doc")?.result as { entry?: string } | null | undefined;
  const mailRes = done?.results?.find((r) => r.tool === "create_email_draft")?.result as { to: string; subject: string; body: string; x_unsent: string; eml: string; txt: string } | null | undefined;
  const liveOutputs: Outputs | null = docRes?.entry && mailRes ? { entry: docRes.entry, email: { to: mailRes.to, subject: mailRes.subject, body: mailRes.body, x_unsent: mailRes.x_unsent }, eml: mailRes.eml, txt: mailRes.txt } : null;
  const sampleOutputs: Outputs | null = sample ? { entry: sample.notes_markdown, email: sample.email, eml: sample.eml, txt: sample.txt } : null;
  const loadSample = async () => {
    setSampleErr("");
    try { setSample(await call<Sample>("/api/sample")); } catch (e) { setSampleErr((e as Error).message); }
  };
  const mail = prep?.actions.find((a) => a.tool === "create_email_draft")?.arguments as { to: string; subject: string; body: string } | undefined;

  return (
    <main className="mx-auto min-h-screen max-w-[980px] px-5 py-8">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight">Groww Review Pulse &amp; Fee Clarifier</h1>
          <p className="mt-1 text-[14px] text-muted">Play Store reviews → weekly product pulse → customer fee explainer.</p>
        </div>
        <Badge tone="sky">Milestone 5</Badge>
      </header>

      <div className="mb-5 flex gap-3 rounded-2xl border border-mint bg-white/70 p-4">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-mint text-mint-ink"><ShieldCheck size={18} strokeWidth={1.75} aria-hidden /></span>
        <p className="text-[14px] font-medium text-mint-ink">Nothing is logged or drafted until you approve. Emails are never sent.</p>
      </div>

      <Card className="mb-5">
        <div className="flex flex-wrap items-center gap-3">
          <div role="group" aria-label="Analysis window" className="inline-flex rounded-2xl border border-[#E2DED5] bg-white p-1">
            {(["recent", "full"] as Win[]).map((w) => (
              <button key={w} type="button" onClick={() => setWin(w)} disabled={!!busy} aria-pressed={win === w}
                className={`rounded-xl px-3.5 py-1.5 text-[13px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint-ink/40 ${win === w ? "bg-mint text-mint-ink" : "text-muted hover:bg-[#F4F2EC]"}`}>
                {w === "recent" ? "Last 7 days" : "Full 74 days"}
              </button>
            ))}
          </div>
          <Btn onClick={() => run(false)} disabled={!!busy || !data}>{busy ? <Loader2 size={16} className="animate-spin" /> : <PlayCircle size={16} strokeWidth={1.75} />}Run analysis</Btn>
          <Btn kind="ghost" onClick={() => run(true)} disabled={!!busy || !data}><RefreshCcw size={15} strokeWidth={1.75} />Re-run (ignore cache)</Btn>
          {secs !== null && !busy && <span className="flex items-center gap-1.5 text-[12.5px] text-muted"><Clock size={13} strokeWidth={1.75} />{secs}s total</span>}
        </div>
        {steps.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2" aria-label="Step timings">
            {steps.map((st) => (
              <Badge key={st.name} tone={st.source === "seed" || st.source === "cache" ? "mint" : st.source === "retried" || st.source === "seed_fallback" ? "peach" : "sky"}>
                {st.name}: {st.secs}s{st.source === "seed" ? " · saved result" : st.source === "seed_fallback" ? " · quota reached, saved result" : st.source === "cache" ? " · cached" : st.source === "fresh" ? " · fresh Gemini run" : st.source === "retried" ? " · retried" : ""}
              </Badge>
            ))}
          </div>
        )}
        {data && <p className="mt-3 text-[12.5px] text-muted">The fee issue is always detected over the full window, {data.profile.windows.full.label}, because 7 days has too few fee mentions.</p>}
      </Card>

      <nav className="mb-4 flex flex-wrap gap-1.5" role="tablist" aria-label="Sections">
        {TABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
            className={`rounded-full px-4 py-2 text-[13.5px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint-ink/40 ${tab === t ? "bg-mint text-mint-ink" : "border border-[#E2DED5] bg-white text-muted hover:bg-[#F4F2EC]"}`}>
            {t}
          </button>
        ))}
      </nav>

      {notice && (
        <div className="mb-4 flex gap-3 rounded-2xl border border-[#F5C9A9] bg-peach p-4 text-[14px] text-[#6B3A15]" role="status">
          <Clock size={18} strokeWidth={1.75} className="mt-0.5 shrink-0" aria-hidden /><span>{notice}</span>
        </div>
      )}
      {err && <div className="mb-4"><ErrorBox text={err} /></div>}
      {busy && <div className="mb-4"><Loading text={busy} /></div>}

      {tab === "Reviews" && (
        <div className="space-y-4">
          {!data ? <Loading text="Loading dataset…" /> : (
            <>
              <div className="grid gap-3 sm:grid-cols-4">
                <Card><p className="text-[12px] text-muted">Clean reviews</p><p className="mt-1 text-2xl font-semibold">{data.profile.rows.toLocaleString()}</p></Card>
                <Card><p className="text-[12px] text-muted">Date range</p><p className="mt-1 text-[14px] font-semibold">{data.profile.date_range[0]} → {data.profile.date_range[1]}</p></Card>
                <Card><p className="text-[12px] text-muted">Average rating</p><p className="mt-1 text-2xl font-semibold">{data.profile.avg_rating}</p></Card>
                <Card><p className="text-[12px] text-muted">Last 7 days</p><p className="mt-1 text-2xl font-semibold">{data.profile.windows.recent.rows}</p></Card>
              </div>
              <Card>
                <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold"><BarChart3 size={16} strokeWidth={1.75} />Rating split</h2>
                {[5, 4, 3, 2, 1].map((s) => {
                  const n = data.profile.rating_split[String(s)] || 0;
                  return (
                    <div key={s} className="mb-1.5 flex items-center gap-3 text-[13px]">
                      <span className="w-6 text-muted">{s}★</span>
                      <div className="h-2.5 flex-1 rounded-full bg-[#EEEBE4]"><div className="h-2.5 rounded-full bg-mint" style={{ width: `${(n / data.profile.rows) * 100}%` }} /></div>
                      <span className="w-10 text-right tabular-nums text-muted">{n}</span>
                    </div>
                  );
                })}
              </Card>
              <Card>
                <h2 className="mb-3 text-[15px] font-semibold">Fee mentions (full window)</h2>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(data.fee_mentions).sort((a, b) => b[1] - a[1]).map(([k, v]) => (
                    <Badge key={k} tone={k === "brokerage" ? "peach" : "lav"}>{k.replace(/_/g, " ")}: {v}</Badge>
                  ))}
                </div>
              </Card>
              <Card>
                <h2 className="mb-3 text-[15px] font-semibold">Sample (50 most-liked clean reviews)</h2>
                <div className="max-h-[420px] space-y-2 overflow-auto pr-1">
                  {data.sample.map((r) => (
                    <div key={r.review_id} className="rounded-xl border border-[#EEEBE4] bg-white p-3">
                      <div className="mb-1 flex flex-wrap items-center gap-2 text-[12px] text-muted"><Stars n={r.rating} /><span>{r.date}</span><span className="flex items-center gap-1"><ThumbsUp size={11} />{r.thumbs_up}</span></div>
                      <p className="text-[14px] leading-relaxed">{r.text}</p>
                    </div>
                  ))}
                </div>
              </Card>
            </>
          )}
        </div>
      )}

      {tab === "Insights" && (!ins ? (busy ? null : <Empty text="Click “Run analysis” to see themes, quotes and the fee issue." />) : (
        <div className="space-y-4">
          <Card className="border-[#F5C9A9] bg-peach/60">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <AlertTriangle size={16} strokeWidth={1.75} className="text-[#8A4B1F]" aria-hidden />
              <h2 className="text-[15px] font-semibold text-[#6B3A15]">Fee issue: {ins.fee_issue.fee_name[0].toUpperCase() + ins.fee_issue.fee_name.slice(1)}</h2>
              <Badge tone="peach">{ins.fee_issue.mention_count} mentions · {ins.fee_window_label}</Badge>
            </div>
            <p className="text-[14px] leading-relaxed text-ink">{ins.fee_issue.confusion}</p>
            <div className="mt-3 flex flex-wrap gap-2 text-[13px]">
              <Badge tone="peach">High / expensive: {ins.fee_issue.breakdown.high_or_expensive}</Badge>
              <Badge tone="peach">Hidden / unexpected: {ins.fee_issue.breakdown.hidden_or_unexpected}</Badge>
              <Badge tone="peach">Unclear: {ins.fee_issue.breakdown.unclear}</Badge>
              <Badge tone="lav">{ins.fee_issue.evidence_review_ids.length} evidence reviews</Badge>
            </div>
            <button type="button" onClick={() => setOpen((o) => ({ ...o, fee: !o.fee }))} className="mt-3 inline-flex items-center gap-1 text-[13px] font-semibold text-[#6B3A15] underline underline-offset-4">
              {open.fee ? <ChevronDown size={14} /> : <ChevronRight size={14} />}Evidence reviews
            </button>
            {open.fee && <div className="mt-2 space-y-2">{ins.fee_issue.evidence_review_ids.map((id) => ins.evidence[id] && <ReviewRow key={id} r={ins.evidence[id]} />)}</div>}
          </Card>

          <Card>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <h2 className="text-[15px] font-semibold">Themes</h2>
              <Badge>{ins.themes.length} themes · top {ins.top_themes.length} ranked</Badge>
              <Badge tone="sky">{ins.review_count} reviews · {ins.window_label}</Badge>
            </div>
            <ol className="space-y-2">
              {ins.themes.map((t) => {
                const rank = ins.top_themes.indexOf(t.name);
                return (
                  <li key={t.name} className="rounded-xl border border-[#EEEBE4] bg-white p-3">
                    <button type="button" className="flex w-full items-start gap-2 text-left" onClick={() => setOpen((o) => ({ ...o, [t.name]: !o[t.name] }))}>
                      {open[t.name] ? <ChevronDown size={16} className="mt-0.5 shrink-0" /> : <ChevronRight size={16} className="mt-0.5 shrink-0" />}
                      <span className="flex-1">
                        <span className="flex flex-wrap items-center gap-2"><span className="text-[14.5px] font-semibold">{t.name}</span>{rank >= 0 && <Badge>Top {rank + 1}</Badge>}<Badge tone={t.sentiment === "negative" ? "peach" : t.sentiment === "positive" ? "mint" : "lav"}>{t.sentiment}</Badge><span className="text-[12.5px] text-muted">{t.count} reviews</span></span>
                        <span className="mt-0.5 block text-[13.5px] text-muted">{t.description}</span>
                      </span>
                    </button>
                    {open[t.name] && <div className="mt-3 space-y-2 pl-6">{t.review_ids.slice(0, 8).map((id) => ins.evidence[id] && <ReviewRow key={id} r={ins.evidence[id]} />)}{t.review_ids.length > 8 && <p className="text-[12px] text-muted">+ {t.review_ids.length - 8} more</p>}</div>}
                  </li>
                );
              })}
            </ol>
          </Card>

          <Card>
            <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold"><MessageSquareQuote size={16} strokeWidth={1.75} />Quotes <Badge tone="sky">{ins.quotes.length} verbatim</Badge></h2>
            <div className="space-y-2">{ins.quotes.map((q) => (
              <blockquote key={q.review_id} className="rounded-xl border border-[#EEEBE4] bg-white p-3 text-[14px] leading-relaxed">
                <div className="mb-1 flex items-center gap-2 text-[12px] text-muted"><Stars n={q.rating} /><span>{q.date}</span><Badge tone="lav">{q.theme}</Badge></div>“{q.text}”
              </blockquote>
            ))}</div>
          </Card>

          <Card>
            <h2 className="mb-1 text-[15px] font-semibold">Key observation</h2>
            <p className="text-[14px] leading-relaxed">{ins.key_observation}</p>
            <h2 className="mb-1 mt-4 text-[15px] font-semibold">Action ideas</h2>
            <ol className="list-decimal space-y-1 pl-5 text-[14px]">{ins.action_ideas.map((a, i) => <li key={i}>{a}</li>)}</ol>
          </Card>
        </div>
      ))}

      {tab === "Weekly pulse" && (!pulse ? (busy ? null : <Empty text="Run the analysis to generate the weekly pulse." />) : (
        <Card>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <FileText size={16} strokeWidth={1.75} aria-hidden /><h2 className="text-[15px] font-semibold">Weekly pulse</h2>
            <Badge tone={pulse.words <= 250 ? "mint" : "peach"}>{pulse.words} / 250 words</Badge>
            <Badge tone="sky">{pulse.sections.length} sections</Badge>
          </div>
          <Markdown text={pulse.markdown} />
        </Card>
      ))}

      {tab === "Fee explainer" && (!exp ? (busy ? null : <Empty text="Run the analysis to generate the fee explainer." />) : (
        <Card>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <FileText size={16} strokeWidth={1.75} aria-hidden /><h2 className="text-[15px] font-semibold">Fee explainer (support snippet)</h2>
            <Badge tone={exp.bullets.length <= 6 ? "mint" : "peach"}>{exp.bullets.length} / 6 bullets</Badge>
            <Badge tone="sky">{exp.sources.length} official links</Badge>
          </div>
          <Markdown text={exp.markdown} />
          <div className="mt-3 space-y-1 text-[12.5px] text-muted">
            {exp.sources.map((s) => <p key={s.url} className="flex items-center gap-1.5"><Link2 size={12} />{s.role === "fact" ? "Fact source" : "Reference only"}: {s.label}</p>)}
          </div>
        </Card>
      ))}

      {tab === "Approval" && (
        <div className="space-y-4">
          {!prep && !done && !busy && <Empty text="Run the analysis first. The exact tool calls will appear here for you to approve or reject." />}

          {prep && (
            <>
              <Card>
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <h2 className="text-[15px] font-semibold">Actions waiting for approval</h2>
                  <Badge tone="lav">backend: {prep.backend}</Badge>
                  <Badge tone="peach">0 actions run so far</Badge>
                </div>
                <p className="mb-3 text-[13.5px] text-muted">Exactly these 2 MCP tool calls will run, in this order. There is no send tool.</p>
                <pre className="max-h-[320px] overflow-auto rounded-xl border border-[#E6E3DC] bg-[#F6F4EF] p-3 text-[12px] leading-relaxed">{JSON.stringify(prep.actions, null, 2)}</pre>
              </Card>
              {mail && (
                <Card>
                  <h2 className="mb-2 flex items-center gap-2 text-[15px] font-semibold"><Mail size={16} strokeWidth={1.75} />Email preview <Badge tone="peach">DRAFT — not sent</Badge></h2>
                  <dl className="space-y-1 text-[13.5px]"><div className="flex gap-2"><dt className="w-16 text-muted">To</dt><dd>{mail.to}</dd></div><div className="flex gap-2"><dt className="w-16 text-muted">Subject</dt><dd className="font-medium">{mail.subject}</dd></div></dl>
                  <div className="mt-2 max-h-[260px] overflow-auto rounded-xl border border-[#EEEBE4] bg-white p-3"><Markdown text={mail.body} /></div>
                </Card>
              )}
              <div className="flex flex-wrap gap-3">
                <Btn onClick={() => decide("approve")} disabled={!!busy}><CheckCircle2 size={16} strokeWidth={1.75} />Approve &amp; run</Btn>
                <Btn kind="danger" onClick={() => decide("reject")} disabled={!!busy}><XCircle size={16} strokeWidth={1.75} />Reject</Btn>
              </div>
            </>
          )}

          {done && (
            <Card>
              <div className="mb-3 flex items-center gap-2">
                {done.decision === "approve" ? <CheckCircle2 size={18} className="text-mint-ink" /> : <XCircle size={18} className="text-[#7A2A33]" />}
                <h2 className="text-[15px] font-semibold">{done.message}</h2>
              </div>
              {done.results?.map((r) => (
                <div key={r.tool} className={`mb-2 rounded-xl border p-3 text-[13.5px] ${r.ok ? "border-[#A9DCC5] bg-mint/30" : "border-[#EDB9BE] bg-rose"}`}>
                  <p className="font-mono text-[12.5px] font-semibold">{r.tool} · {r.ok ? "ok" : "failed"}</p>
                  {r.error && <p>{r.error}</p>}
                </div>
              ))}
              {liveOutputs && <div className="mt-4"><OutputsView o={liveOutputs} /></div>}
              {done.log && done.log.length > 0 && (
                <details className="mt-4"><summary className="cursor-pointer text-[13px] font-semibold text-muted">Approval log</summary>
                  <pre className="mt-2 max-h-[200px] overflow-auto rounded-xl bg-[#F6F4EF] p-3 text-[11.5px]">{done.log.map((l) => JSON.stringify(l)).join("\n")}</pre></details>
              )}
            </Card>
          )}

          <Card>
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-[15px] font-semibold">Sample output</h2>
              {!sample ? (
                <button type="button" onClick={loadSample} className="inline-flex items-center gap-1.5 rounded-lg text-[14px] font-semibold text-mint-ink underline decoration-mint-ink/30 underline-offset-4 hover:decoration-mint-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint-ink/40">
                  <Link2 size={14} strokeWidth={1.75} />View last committed sample run
                </button>
              ) : (
                <button type="button" onClick={() => setSample(null)} className="text-[13px] font-semibold text-muted underline underline-offset-4">Hide sample</button>
              )}
            </div>
            <p className="mt-1 text-[13px] text-muted">An approved run committed to the repo (docs/). Reviewers can read it before approving anything.</p>
            {sampleErr && <div className="mt-3"><ErrorBox text={sampleErr} /></div>}
            {sampleOutputs && <div className="mt-4"><OutputsView o={sampleOutputs} /></div>}
          </Card>

        </div>
      )}

      <footer className="mt-10 border-t border-[#EEEBE4] pt-4 text-center text-[12px] text-muted">
        Public, anonymised Play Store reviews (2026-10-11 → 2026-12-23). Fee facts come only from official Groww and SEBI pages. Not affiliated with Groww.
      </footer>
    </main>
  );
}
