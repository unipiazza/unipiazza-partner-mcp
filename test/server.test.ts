import { beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

const { getCatalogMock, callToolMock } = vi.hoisted(() => ({
  getCatalogMock: vi.fn(),
  callToolMock: vi.fn(),
}));

vi.mock("../src/backend.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/backend.ts")>()),
  getCatalog: getCatalogMock,
  callTool: callToolMock,
}));

const CATALOG = {
  tools: [
    {
      name: "get_stats",
      title: "Statistiche generali",
      description: "Statistiche del locale",
      input_schema: {
        type: "object",
        properties: { shop_ids: { type: "array", items: { type: "string" } } },
        required: [],
      },
      read_only: true,
    },
  ],
  prompts: [
    {
      name: "assistant_weekly_performance",
      title: "Com'è andata questa settimana?",
      description: "Com'è andata questa settimana?",
      text: "Analizza l'andamento del mio locale in questa settimana.",
    },
  ],
};

async function connect() {
  const { createServer } = await import("../src/core/server.ts");
  const server = createServer({ apiKey: "unp_key" });
  const client = new Client({ name: "test-client", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

describe("MCP server", () => {
  beforeEach(() => {
    getCatalogMock.mockReset().mockResolvedValue(CATALOG);
    callToolMock.mockReset();
  });

  it("sends the server instructions on connect", async () => {
    const { SERVER_INSTRUCTIONS } = await import("../src/instructions.ts");
    const client = await connect();
    expect(client.getInstructions()).toBe(SERVER_INSTRUCTIONS);
  });

  it("lists the backend tools with read-only annotations", async () => {
    const client = await connect();
    const { tools } = await client.listTools();

    expect(tools).toEqual([
      expect.objectContaining({
        name: "get_stats",
        title: "Statistiche generali",
        inputSchema: CATALOG.tools[0].input_schema,
        annotations: {
          title: "Statistiche generali",
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      }),
    ]);
  });

  it("relays tool calls to the backend with the caller key and client name", async () => {
    callToolMock.mockResolvedValue({ visits: 12 });
    const client = await connect();

    const result = await client.callTool({ name: "get_stats", arguments: { shop_ids: ["s1"] } });

    expect(callToolMock).toHaveBeenCalledWith("unp_key", "get_stats", { shop_ids: ["s1"] }, "test-client");
    expect(result).toEqual({ content: [{ type: "text", text: '{"visits":12}' }] });
  });

  it("returns backend errors as tool errors the model can read", async () => {
    callToolMock.mockRejectedValue(new Error("Specifica shop_ids"));
    const client = await connect();

    const result = await client.callTool({ name: "get_stats", arguments: {} });

    expect(result).toEqual({
      content: [{ type: "text", text: "Errore get_stats: Specifica shop_ids" }],
      isError: true,
    });
  });

  it("tells the user to reconnect when the backend rejects the partner key", async () => {
    const { BackendError } = await import("../src/backend.ts");
    callToolMock.mockRejectedValue(new BackendError(401, "Unauthorized"));
    const client = await connect();

    const result: any = await client.callTool({ name: "get_stats", arguments: {} });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("revocato o scaduto");
  });

  it("serves the assistant suggestions as prompts", async () => {
    const client = await connect();

    const { prompts } = await client.listPrompts();
    expect(prompts).toEqual([
      expect.objectContaining({ name: "assistant_weekly_performance", title: "Com'è andata questa settimana?" }),
    ]);

    const prompt = await client.getPrompt({ name: "assistant_weekly_performance" });
    expect(prompt.messages).toEqual([
      { role: "user", content: { type: "text", text: CATALOG.prompts[0].text } },
    ]);

    await expect(client.getPrompt({ name: "missing" })).rejects.toThrow(/Prompt non trovato/);
  });
});
