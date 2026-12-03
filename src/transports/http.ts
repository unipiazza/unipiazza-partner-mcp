import { createServer } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import {
  getOAuthProtectedResourceMetadataUrl,
  mcpAuthRouter,
} from "@modelcontextprotocol/sdk/server/auth/router.js";
import { requireBearerAuth } from "@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js";
import { createServer as createMcpServer } from "../core/server.js";
import { UnipiazzaOAuthProvider } from "../auth/oauth-provider.js";
import { getOAuthStore } from "../auth/store-factory.js";
import { renderHomePage, ROBOTS_TXT } from "../pages.js";

const PORT = Number(process.env.PORT || 3001);
const HOST = process.env.HOST || "127.0.0.1";
const PUBLIC_BASE_URL = process.env.PUBLIC_BASE_URL
  || `http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT}`;
const REMOTE_MCP_SCOPE = "mcp";
const RESOURCE_SERVER_URL = new URL("/mcp", PUBLIC_BASE_URL);
const TRUST_PROXY = process.env.TRUST_PROXY;
const DEFAULT_ALLOWED_HOSTS = [
  new URL(PUBLIC_BASE_URL).hostname,
  "localhost",
  "127.0.0.1",
  "[::1]",
];
const ALLOWED_HOSTS = [
  ...new Set(
    process.env.ALLOWED_HOSTS
      ? process.env.ALLOWED_HOSTS.split(",").map((value) => value.trim()).filter(Boolean)
      : DEFAULT_ALLOWED_HOSTS,
  ),
];

let oauthProviderPromise: Promise<UnipiazzaOAuthProvider> | undefined;

async function getOAuthProvider() {
  if (!oauthProviderPromise) {
    oauthProviderPromise = getOAuthStore().then(
      (store) => new UnipiazzaOAuthProvider(store, new URL(PUBLIC_BASE_URL)),
    );
  }

  return oauthProviderPromise;
}

function writeJsonError(res: any, statusCode: number, message: string) {
  res.status(statusCode).json({
    jsonrpc: "2.0",
    error: { code: -32000, message },
    id: null,
  });
}

function logError(message: string, error: any) {
  console.error(JSON.stringify({ level: "error", message, error: error?.message }));
}

function renderPendingCompletionPage(requestId: string) {
  const completionUrl = `/oauth/authorize/complete/${requestId}`;

  return `<!doctype html>
<html lang="it">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Autorizzazione in corso</title>
  </head>
  <body>
    <p>Autorizzazione in corso…</p>
    <script>
      window.setTimeout(function () {
        window.location.replace(${JSON.stringify(completionUrl)});
      }, 1200);
    </script>
  </body>
</html>`;
}

async function requireRemoteBearerAuth(req: any, res: any, next: any) {
  try {
    const oauthProvider = await getOAuthProvider();
    return requireBearerAuth({
      verifier: oauthProvider,
      requiredScopes: [REMOTE_MCP_SCOPE],
      resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(
        RESOURCE_SERVER_URL,
      ),
    })(req, res, next);
  } catch (error) {
    return next(error);
  }
}

// Stateless Streamable HTTP: every POST gets its own server and transport, so
// nothing is lost on restart and no session id is issued or checked. The tools
// need no server-to-client stream, hence plain JSON responses.
async function handleMcpPost(req: any, res: any) {
  const apiKey = req.auth?.extra?.apiKey;
  if (typeof apiKey !== "string") {
    writeJsonError(res, 401, "Unauthorized");
    return;
  }

  const server = createMcpServer({
    apiKey,
    clientName: String(req.headers["user-agent"] || "").slice(0, 80) || undefined,
  });
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  res.on("close", () => {
    void transport.close();
    void server.close();
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (error: any) {
    logError("http_request_failed", error);
    if (!res.headersSent) {
      writeJsonError(res, 500, "Internal server error");
    }
  }
}

export function createRemoteHttpApp() {
  const app = createMcpExpressApp({
    host: HOST,
    allowedHosts: ALLOWED_HOSTS,
  });

  if (TRUST_PROXY) {
    const trustProxyValue =
      TRUST_PROXY === "true"
        ? true
        : TRUST_PROXY === "false"
          ? false
          : Number.isNaN(Number(TRUST_PROXY))
            ? TRUST_PROXY
            : Number(TRUST_PROXY);
    app.set("trust proxy", trustProxyValue);
  }

  app.get("/health", (_req: any, res: any) => {
    res.status(200).json({ ok: true, transport: "http" });
  });

  app.get("/", async (_req: any, res: any) => {
    try {
      res.status(200).type("html").send(await renderHomePage(PUBLIC_BASE_URL));
    } catch (error: any) {
      logError("home_page_failed", error);
      res.status(503).type("text").send("Catalogo non disponibile, riprova tra poco.");
    }
  });

  app.get("/robots.txt", (_req: any, res: any) => {
    res.status(200).type("text").send(ROBOTS_TXT);
  });

  app.get("/oauth/authorize/complete/:requestId", async (req: any, res: any) => {
    try {
      const oauthProvider = await getOAuthProvider();
      const result = await oauthProvider.completePendingAuthorization(
        req.params.requestId,
      );

      if (result.status === "complete") {
        res.redirect(result.redirectUrl);
        return;
      }

      if (result.status === "pending") {
        res.status(200).type("html").send(renderPendingCompletionPage(req.params.requestId));
        return;
      }

      res.status(400).send(result.message);
    } catch (error: any) {
      logError("oauth_completion_failed", error);
      res.status(500).send("Errore durante l'autorizzazione.");
    }
  });

  app.use(async (req: any, res: any, next: any) => {
    try {
      const oauthProvider = await getOAuthProvider();
      return mcpAuthRouter({
        provider: oauthProvider,
        issuerUrl: new URL(PUBLIC_BASE_URL),
        baseUrl: new URL(PUBLIC_BASE_URL),
        resourceServerUrl: RESOURCE_SERVER_URL,
        resourceName: "Unipiazza",
        scopesSupported: [REMOTE_MCP_SCOPE],
        serviceDocumentationUrl: new URL(PUBLIC_BASE_URL),
      })(req, res, next);
    } catch (error) {
      return next(error);
    }
  });

  app.post("/mcp", requireRemoteBearerAuth, handleMcpPost);

  // No sessions: no server-initiated stream (GET) and nothing to terminate (DELETE)
  app.all("/mcp", (_req: any, res: any) => {
    res.setHeader("Allow", "POST");
    writeJsonError(res, 405, "Method not allowed.");
  });

  app.use((_req: any, res: any) => {
    res.status(404).json({ error: "Not found" });
  });

  return app;
}

export function createRemoteHttpServer() {
  return createServer(createRemoteHttpApp());
}

export async function startRemoteHttpServer() {
  const server = createRemoteHttpServer();

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(PORT, HOST, () => resolve());
  });

  console.error(`Unipiazza MCP server listening over HTTP on ${PUBLIC_BASE_URL}`);
}
