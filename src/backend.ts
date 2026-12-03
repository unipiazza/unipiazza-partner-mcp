// Client of the Unipiazza backend: the tool and prompt catalog and the tool
// execution both live there (/api/partner/mcp/tools), this server only relays.

import { warnOnMissingTools } from "./instructions.js";

const API_BASE_URL = process.env.API_BASE_URL || "https://api.unipiazza.it";
const CATALOG_TTL_MS = 5 * 60 * 1000;
// A stuck backend must not hold MCP requests open indefinitely
const REQUEST_TIMEOUT_MS = 30 * 1000;

export type CatalogTool = {
  name: string;
  title: string;
  description: string;
  input_schema: Record<string, unknown>;
  read_only: boolean;
};

export type CatalogPrompt = {
  name: string;
  title: string;
  description: string;
  text: string;
};

export type Catalog = {
  tools: CatalogTool[];
  prompts: CatalogPrompt[];
};

export class BackendError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

let cachedCatalog: { value: Catalog; expiresAt: number } | undefined;

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(new URL(path, API_BASE_URL), {
      ...init,
      headers: { "Content-Type": "application/json", ...init.headers },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new BackendError(504, "Unipiazza non ha risposto in tempo, riprova tra poco.");
    }
    throw error;
  }
  const body = await response.json().catch(() => undefined);

  if (!response.ok) {
    // Backend errors are { msg, error: true }
    const message =
      typeof body?.msg === "string" ? body.msg : `HTTP ${response.status}`;
    throw new BackendError(response.status, message);
  }

  return body as T;
}

// The catalog is the same for every account, so one cached copy serves all
export async function getCatalog(): Promise<Catalog> {
  if (cachedCatalog && cachedCatalog.expiresAt > Date.now()) {
    return cachedCatalog.value;
  }

  const value = await request<Catalog>("/api/partner/mcp/tools");
  warnOnMissingTools(value.tools.map((tool) => tool.name));
  cachedCatalog = { value, expiresAt: Date.now() + CATALOG_TTL_MS };
  return value;
}

export function clearCatalogCache() {
  cachedCatalog = undefined;
}

export async function callTool(
  apiKey: string,
  name: string,
  args: Record<string, unknown>,
  clientName?: string,
): Promise<unknown> {
  const body = await request<{ result: unknown }>(
    `/api/partner/mcp/tools/${encodeURIComponent(name)}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        ...(clientName ? { "X-MCP-Client": clientName } : {}),
      },
      body: JSON.stringify(args),
    },
  );
  return body.result;
}

// False when the backend rejects the partner key (revoked, or expired after
// 90 days without use). Any other failure counts as valid: a backend hiccup
// must not log every client out.
export async function isApiKeyValid(apiKey: string): Promise<boolean> {
  try {
    await request("/api/partner/mcp/auth/key", {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    return true;
  } catch (error) {
    return !(error instanceof BackendError && (error.status === 401 || error.status === 403));
  }
}

export type BackendAuthInitResponse = {
  session_id: string;
  auth_url: string;
  expires_in?: number;
};

export type BackendAuthPollResponse =
  | { status: "pending" }
  | { status: "complete"; api_key: string };

export type BackendAuthInitOptions = {
  // Page of this server the partner app opens after "Autorizza"
  returnTo?: string;
  // Name the OAuth client declared (client_name): shown on the authorization
  // page and in the Slack alert of new logins, never trusted
  client?: string;
  // Where the OAuth code goes (host of the client redirect_uri), shown on the
  // authorization page
  redirectHost?: string;
  // The key is released only with the completion code that the partner app
  // appends to returnTo, see completePendingAuthorization()
  bind?: boolean;
};

// Login flow of the partner web app: init returns the page where the partner
// authorizes, poll returns the API key once they did
export async function initBackendAuthSession(
  { returnTo, client, redirectHost, bind }: BackendAuthInitOptions = {},
): Promise<BackendAuthInitResponse> {
  return request<BackendAuthInitResponse>("/api/partner/mcp/auth/init", {
    method: "POST",
    body: JSON.stringify({
      ...(returnTo ? { return_to: returnTo } : {}),
      ...(client ? { client } : {}),
      ...(redirectHost ? { redirect_host: redirectHost } : {}),
      ...(bind ? { bind: true } : {}),
    }),
  });
}

export async function pollBackendAuthSession(
  sessionId: string,
  completion?: string,
): Promise<BackendAuthPollResponse> {
  const query = completion ? `?completion=${encodeURIComponent(completion)}` : "";
  return request<BackendAuthPollResponse>(
    `/api/partner/mcp/auth/poll/${encodeURIComponent(sessionId)}${query}`,
  );
}
