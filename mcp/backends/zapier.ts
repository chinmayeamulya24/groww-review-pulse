import type { Backend } from "../tools";

/** Zapier is not configured in this version (blocked on the work laptop). This stub always throws. */
const notConfigured = () => {
  throw new Error("Zapier backend is not configured. Set mcp.backend to \"local\" in config.json.");
};

export const zapierBackend: Backend = {
  name: "zapier",
  appendToDoc: async () => notConfigured(),
  createEmailDraft: async () => notConfigured(),
};
