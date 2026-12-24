// Minimal text-to-PDF writer (no dependencies): turns docs/weekly_pulse.md into docs/weekly_pulse.pdf.
// Uses the built-in Helvetica font, so it is limited to Latin-1 text. Other characters are mapped to safe look-alikes.
import fs from "fs";

const md = fs.readFileSync("docs/weekly_pulse.md", "utf8");
const MAP = { "★": "*", "☆": "-", "“": '"', "”": '"', "‘": "'", "’": "'", "…": "...", "—": "-", "–": "-", "·": "|", "₹": "Rs.", "→": "->" };
const clean = (s) => s.replace(/\*\*/g, "").replace(/[^\x00-\xff]/g, (c) => MAP[c] ?? "?").replace(/[()\\]/g, (c) => "\\" + c);

const W = 595, H = 842, M = 56;
const lines = [];
const wrap = (text, size, indent = 0) => {
  const max = Math.floor((W - 2 * M - indent) / (size * 0.5));
  const out = []; let cur = "";
  for (const w of text.split(/\s+/)) {
    if ((cur + " " + w).trim().length > max) { out.push(cur); cur = w; } else cur = (cur + " " + w).trim();
  }
  if (cur) out.push(cur);
  return out;
};
for (const raw of md.split("\n")) {
  const t = raw.trim();
  if (!t) { lines.push({ t: "", size: 6, bold: false, indent: 0 }); continue; }
  if (t.startsWith("# ")) { lines.push({ t: clean(t.slice(2)), size: 20, bold: true, indent: 0, gap: 6 }); continue; }
  if (t.startsWith("## ")) { lines.push({ t: "", size: 6, bold: false, indent: 0 }); lines.push({ t: clean(t.slice(3)), size: 13, bold: true, indent: 0, gap: 2 }); continue; }
  const listed = /^(\d+\.|-)\s/.test(t);
  for (const [i, l] of wrap(clean(t), 10.5, listed ? 14 : 0).entries()) lines.push({ t: l, size: 10.5, bold: false, indent: listed && i > 0 ? 14 : 0 });
}

const pages = [[]]; let y = H - M;
for (const l of lines) {
  const step = l.size * 1.45 + (l.gap || 0);
  if (y - step < M) { pages.push([]); y = H - M; }
  y -= step;
  pages[pages.length - 1].push({ ...l, y });
}

const objs = [];
const add = (s) => { objs.push(s); return objs.length; };
const fontR = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
const fontB = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
const pageIds = [];
const pagesId = objs.length + pages.length * 2 + 1;
for (const p of pages) {
  const stream = p.map((l) => `BT /${l.bold ? "F2" : "F1"} ${l.size} Tf ${M + l.indent} ${l.y.toFixed(1)} Td (${l.t}) Tj ET`).join("\n");
  const c = add(`<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`);
  pageIds.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${W} ${H}] /Contents ${c} 0 R /Resources << /Font << /F1 ${fontR} 0 R /F2 ${fontB} 0 R >> >> >>`));
}
add(`<< /Type /Pages /Kids [${pageIds.map((i) => `${i} 0 R`).join(" ")}] /Count ${pageIds.length} >>`);
const cat = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);

let pdf = "%PDF-1.4\n"; const offs = [];
objs.forEach((o, i) => { offs.push(Buffer.byteLength(pdf, "latin1")); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
const xref = Buffer.byteLength(pdf, "latin1");
pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("");
pdf += `trailer\n<< /Size ${objs.length + 1} /Root ${cat} 0 R >>\nstartxref\n${xref}\n%%EOF`;
fs.writeFileSync("docs/weekly_pulse.pdf", Buffer.from(pdf, "latin1"));
console.log(`docs/weekly_pulse.pdf written: ${pages.length} page(s), ${objs.length} objects`);
