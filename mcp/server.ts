import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { config } from "../lib/config";
import { AppendToDocArgs, CreateEmailDraftArgs, TOOL_SPECS, type Backend } from "./tools";
import { localBackend } from "./backends/local";
import { zapierBackend } from "./backends/zapier";

export function pickBackend(): Backend {
  return config.mcp.backend === "zapier" ? zapierBackend : localBackend;
}

const asText = (obj: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(obj) }] });
const asError = (e: unknown) => ({ isError: true, content: [{ type: "text" as const, text: JSON.stringify({ ok: false, error: (e as Error).message }) }] });

/** MCP server "groww-pulse". Registers exactly two tools. No send tool exists. */
export function createServer(backend: Backend = pickBackend()): McpServer {
  const server = new McpServer({ name: "groww-pulse", version: "1.1.0" });

  server.tool(TOOL_SPECS[0].name, TOOL_SPECS[0].description, AppendToDocArgs.shape, async (args) => {
    try { return asText(await backend.appendToDoc(args)); } catch (e) { return asError(e); }
  });

  server.tool(TOOL_SPECS[1].name, TOOL_SPECS[1].description, CreateEmailDraftArgs.shape, async (args) => {
    try { return asText(await backend.createEmailDraft(args)); } catch (e) { return asError(e); }
  });

  return server;
}
