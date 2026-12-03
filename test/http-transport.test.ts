import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const { callToolMock } = vi.hoisted(() => ({ callToolMock: vi.fn() }));

vi.mock("../src/backend.js", () => ({
  BackendError: class extends Error {},
  getCatalog: async () => ({
    tools: [
      {
        name: "get_stats",
        title: "Statistiche <generali>",
        description: "Statistiche del locale",
        input_schema: { type: "object", properties: {}, required: [] },
        read_only: true,
      },
    ],
    prompts: [{ name: "p1", title: "Prompt uno", description: "Prompt uno", text: "Ciao" }],
  }),
  callTool: callToolMock,
}));

// Any bearer token "valid-token" stands for the partner key "unp_key"
vi.mock("../src/auth/oauth-provider.js", async () => {
  const { InvalidTokenError } = await import("@modelcontextprotocol/sdk/server/auth/errors.js");
  return { MCP_SCOPE: "mcp", UnipiazzaOAuthProvider: class {
    clientsStore = {
      getClient: async (clientId: string) =>
        clientId === "client-1" ? { client_id: clientId, client_name: "Claude" } : undefined,
    };
    async verifyAccessToken(token: string) {
      if (token !== "valid-token") throw new InvalidTokenError("Invalid access token");
      return {
        token,
        clientId: "client-1",
        scopes: ["mcp"],
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
        extra: { apiKey: "unp_key" },
      };
    }
  } };
});

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "http://127.0.0.1:3999";
  const { createRemoteHttpServer } = await import("../src/transports/http.ts");
  server = createRemoteHttpServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

function rpc(body: unknown, headers: Record<string, string> = {}) {
  return fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: "Bearer valid-token",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

describe("remote HTTP transport", () => {
  it("serves a full MCP client session without server-side state", async () => {
    callToolMock.mockResolvedValue({ visits: 3 });
    const client = new Client({ name: "http-test", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
      requestInit: { headers: { Authorization: "Bearer valid-token" } },
    });
    await client.connect(transport);

    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(["get_stats"]);

    const result = await client.callTool({ name: "get_stats", arguments: {} });
    expect(result.content).toEqual([{ type: "text", text: '{"visits":3}' }]);
    // The name the OAuth client registered with, not the User-Agent
    expect(callToolMock).toHaveBeenCalledWith("unp_key", "get_stats", {}, "Claude");
    expect(transport.sessionId).toBeUndefined();

    await client.close();
  });

  it("accepts requests carrying a stale session id, e.g. after a restart", async () => {
    const response = await rpc(
      { jsonrpc: "2.0", id: 1, method: "tools/list" },
      { "mcp-session-id": "lost-session", "mcp-protocol-version": "2025-06-18" },
    );

    expect(response.status).toBe(200);
    expect((await response.json()).result.tools).toHaveLength(1);
  });

  it("requires a valid bearer token", async () => {
    const response = await rpc(
      { jsonrpc: "2.0", id: 1, method: "tools/list" },
      { Authorization: "Bearer nope" },
    );

    expect(response.status).toBe(401);
  });

  it("answers 405 to GET and DELETE on /mcp", async () => {
    for (const method of ["GET", "DELETE"]) {
      const response = await fetch(`${baseUrl}/mcp`, { method });
      expect(response.status).toBe(405);
      expect(response.headers.get("allow")).toBe("POST");
    }
  });

  it("publishes a home page with the live catalog and a robots.txt", async () => {
    const home = await fetch(`${baseUrl}/`);
    const html = await home.text();

    expect(home.status).toBe(200);
    expect(html).toContain("Statistiche &lt;generali&gt;");
    expect(html).toContain("Prompt uno");
    expect(html).toContain("http://127.0.0.1:3999/mcp");

    const robots = await fetch(`${baseUrl}/robots.txt`);
    expect(await robots.text()).toContain("Disallow: /");
  });
});
