import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListToolsRequestSchema,
  McpError,
  ErrorCode,
} from "@modelcontextprotocol/sdk/types.js";
import { BackendError, callTool, getCatalog } from "../backend.js";
import { SERVER_VERSION } from "../version.js";

export type CreateServerOptions = {
  // Partner API key of the caller (OAuth token mapping or PARTNER_API_KEY)
  apiKey: string;
  // Client label sent to the backend usage log; defaults to the MCP clientInfo
  clientName?: string;
};

const INSTRUCTIONS =
  "Dati del programma fedeltà Unipiazza dei locali del partner: clienti, visite, statistiche, campagne, automazioni, premi, e la guida d'uso di Unipiazza. Chiama list_shops per primo e passa shop_ids agli altri tool. Sola lettura.";

export function createServer({ apiKey, clientName }: CreateServerOptions) {
  const server = new Server(
    { name: "unipiazza", title: "Unipiazza", version: SERVER_VERSION },
    {
      capabilities: { tools: {}, prompts: {} },
      instructions: INSTRUCTIONS,
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const { tools } = await getCatalog();
    return {
      tools: tools.map((tool) => ({
        name: tool.name,
        title: tool.title,
        description: tool.description,
        inputSchema: tool.input_schema as any,
        annotations: {
          title: tool.title,
          readOnlyHint: tool.read_only,
          destructiveHint: !tool.read_only,
          idempotentHint: tool.read_only,
          openWorldHint: false,
        },
      })),
    };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    try {
      const result = await callTool(
        apiKey,
        name,
        args ?? {},
        clientName ?? server.getClientVersion()?.name,
      );
      return { content: [{ type: "text", text: JSON.stringify(result) }] };
    } catch (error: any) {
      const message =
        error instanceof BackendError && error.status === 401
          ? "Accesso a Unipiazza revocato o scaduto: scollega e ricollega il connettore."
          : // Backend messages are meant for the model: scope errors, missing shop_ids
            error.message;
      return {
        content: [{ type: "text", text: `Errore ${name}: ${message}` }],
        isError: true,
      };
    }
  });

  server.setRequestHandler(ListPromptsRequestSchema, async () => {
    const { prompts } = await getCatalog();
    return {
      prompts: prompts.map(({ name, title, description }) => ({
        name,
        title,
        description,
      })),
    };
  });

  server.setRequestHandler(GetPromptRequestSchema, async (request) => {
    const { prompts } = await getCatalog();
    const prompt = prompts.find((item) => item.name === request.params.name);
    if (!prompt) {
      throw new McpError(ErrorCode.InvalidParams, `Prompt non trovato: ${request.params.name}`);
    }
    return {
      description: prompt.description,
      messages: [{ role: "user", content: { type: "text", text: prompt.text } }],
    };
  });

  return server;
}
