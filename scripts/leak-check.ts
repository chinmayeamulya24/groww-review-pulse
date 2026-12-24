export {};
/**
 * Key-leak grep (T12). Scans tracked/staged files for key patterns and for the exact secret values in .env.local.
 * Usage: tsx scripts/leak-check.ts [--staged]
 * Never prints a secret: only the file name and the pattern name.
 */
import fs from "fs";
import path from "path";
import { execSync } from "child_process";

const PATTERNS: [string, RegExp][] = [
  ["Google API key (AIza…)", /AIza[0-9A-Za-z_-]{20,}/],
  ["Groq key (gsk_…)", /\bgsk_[0-9A-Za-z]{20,}/],
  ["GitHub token (github_pat_…)", /github_pat_[0-9A-Za-z_]{20,}/],
  ["GitHub token (ghp_…)", /\bghp_[0-9A-Za-z]{20,}/],
  ["Vercel token (vcp_…)", /\bvcp_[0-9A-Za-z]{20,}/],
  ["Zapier MCP URL", /zapier\.com\/api\/mcp/],
  ["Anthropic key (sk-ant-…)", /sk-ant-[0-9A-Za-z_-]{20,}/],
];

function secretValues(): string[] {
  const vals: string[] = [];
  for (const f of [".env.local", path.join("..", "groww-mf-faq", ".env.local")]) {
    try {
      for (const line of fs.readFileSync(f, "utf8").split(/\r?\n/)) {
        const m = line.match(/^([A-Z_]+)=(.*)$/);
        if (m && /KEY|TOKEN|SECRET/.test(m[1]) && m[2].trim().length >= 12) vals.push(m[2].trim());
      }
    } catch { /* file may not exist */ }
  }
  return vals;
}

export function scan(files: string[]): { file: string; what: string }[] {
  const secrets = secretValues();
  const hits: { file: string; what: string }[] = [];
  for (const f of files) {
    if (/\.(png|jpg|pdf|ico|woff2?)$/i.test(f)) continue;
    let text = "";
    try { text = fs.readFileSync(f, "utf8"); } catch { continue; }
    for (const [name, re] of PATTERNS) if (re.test(text)) hits.push({ file: f, what: name });
    for (const s of secrets) if (text.includes(s)) hits.push({ file: f, what: "exact value from an .env.local file" });
  }
  return hits;
}

export function listFiles(staged: boolean): string[] {
  const cmd = staged ? "git diff --cached --name-only --diff-filter=ACMR" : "git ls-files";
  return execSync(cmd, { encoding: "utf8" }).split(/\r?\n/).filter(Boolean);
}

if (process.argv[1] && /leak-check/.test(process.argv[1])) {
  const files = listFiles(process.argv.includes("--staged"));
  const hits = scan(files);
  if (hits.length) {
    for (const h of hits) console.error(`LEAK: ${h.what} in ${h.file}`);
    process.exit(1);
  }
  console.log(`leak check clean (${files.length} files scanned)`);
}
