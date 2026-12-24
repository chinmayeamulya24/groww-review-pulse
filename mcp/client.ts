import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "./server";
import { TOOL_NAMES, type Backend } from "./tools";
import type { ToolCall } from "../lib/types";

export type ToolResult = { tool: string; ok: boolean; result: Record<string, unknown> | null; error?: string };

/** Opens an in-memory MCP connection (client <-> server), so the app really speaks MCP end to end. */
async function connect(backend?: Backend) {
  const server = createServer(backend);
  const client = new Client({ name: "groww-pulse-client", version: "1.1.0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, close: async () => { await client.close(); await server.close(); } };
}

export async function listTools(backend?: Backend): Promise<string[]> {
  const { client, close } = await connect(backend);
  try {
    return (await client.listTools()).tools.map((t) => t.name).sort();
  } finally {
    await close();
  }
}

/**
 * Runs the calls in order on any connected MCP client (ours, or a remote server later).
 * Refuses every tool that is not on the two-tool allow-list, even if the server offers it (e.g. a send tool).
 */
export async function runToolCallsOn(client: Client, calls: ToolCall[]): Promise<ToolResult[]> {
  const results: ToolResult[] = [];
  const available = new Set((await client.listTools()).tools.map((t) => t.name));
  for (const c of calls) {
    if (!(TOOL_NAMES as readonly string[]).includes(c.tool) || !available.has(c.tool)) {
      results.push({ tool: c.tool, ok: false, result: null, error: `Tool "${c.tool}" is not allowed.` });
      break;
    }
    const res = await client.callTool({ name: c.tool, arguments: c.arguments as Record<string, unknown> });
    const text = (res.content as { type: string; text?: string }[] | undefined)?.find((x) => x.type === "text")?.text || "{}";
    const parsed = JSON.parse(text) as Record<string, unknown>;
    if (res.isError) {
      results.push({ tool: c.tool, ok: false, result: null, error: String(parsed.error || "tool failed") });
      break; // do not run the second action if the first failed
    }
    results.push({ tool: c.tool, ok: true, result: parsed });
  }
  return results;
}

export async function runToolCalls(calls: ToolCall[], backend?: Backend): Promise<ToolResult[]> {
  const { client, close } = await connect(backend);
  try {
    return await runToolCallsOn(client, calls);
  } finally {
    await close();
  }
}
