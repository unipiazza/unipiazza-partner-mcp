import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "../core/server.js";

export async function startStdioServer() {
  const apiKey = process.env.PARTNER_API_KEY;
  if (!apiKey) {
    throw new Error("PARTNER_API_KEY is not set: run `npm run setup` first.");
  }

  const server = createServer({ apiKey });
  await server.connect(new StdioServerTransport());
  console.error("Unipiazza MCP server started over stdio");
}
