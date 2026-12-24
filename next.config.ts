import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  outputFileTracingRoot: path.resolve(__dirname),
  // Data, prompts and saved source pages are read from disk at runtime on Vercel.
  outputFileTracingIncludes: {
    "/api/**/*": ["./data/**/*", "./prompts/**/*", "./docs/**/*", "./config.json"],
  },
  serverExternalPackages: ["@modelcontextprotocol/sdk"],
};

export default nextConfig;

