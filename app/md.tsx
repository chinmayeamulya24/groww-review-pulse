import React from "react";

/** Tiny markdown renderer for our own fixed templates (headings, lists, **bold**, [links](url), plain lines). */
function inline(text: string, key: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g).filter(Boolean);
  return parts.map((p, i) => {
    const b = p.match(/^\*\*(.+)\*\*$/);
    if (b) return <strong key={`${key}${i}`}>{b[1]}</strong>;
    const l = p.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (l) return <a key={`${key}${i}`} href={l[2]} target="_blank" rel="noopener noreferrer">{l[1]}</a>;
    return <React.Fragment key={`${key}${i}`}>{p}</React.Fragment>;
  });
}

export function Markdown({ text }: { text: string }) {
  const lines = text.split("\n");
  const out: React.ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const Tag = list.ordered ? "ol" : "ul";
    out.push(<Tag key={`l${out.length}`}>{list.items.map((it, i) => <li key={i}>{inline(it, `li${i}`)}</li>)}</Tag>);
    list = null;
  };
  lines.forEach((raw, idx) => {
    const line = raw.trimEnd();
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    const ol = line.match(/^\d+\.\s+(.*)$/);
    const ul = line.match(/^[-*]\s+(.*)$/);
    if (ol || ul) {
      const ordered = !!ol;
      if (!list || list.ordered !== ordered) { flush(); list = { ordered, items: [] }; }
      list.items.push((ol || ul)![1]);
      return;
    }
    flush();
    if (h) {
      const Tag = (h[1].length === 1 ? "h1" : "h2") as "h1" | "h2";
      out.push(<Tag key={idx}>{inline(h[2], `h${idx}`)}</Tag>);
    } else if (line.trim()) {
      out.push(<p key={idx}>{inline(line, `p${idx}`)}</p>);
    }
  });
  flush();
  return <div className="prose-pulse">{out}</div>;
}
