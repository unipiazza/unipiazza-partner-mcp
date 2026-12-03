import { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import {
  AuthorizationParams,
  OAuthServerProvider,
} from "@modelcontextprotocol/sdk/server/auth/provider.js";
import {
  InvalidGrantError,
  InvalidRequestError,
  InvalidTokenError,
} from "@modelcontextprotocol/sdk/server/auth/errors.js";
import { OAuthClientInformationFull } from "@modelcontextprotocol/sdk/shared/auth.js";
import {
  BackendError,
  initBackendAuthSession,
  isApiKeyValid,
  pollBackendAuthSession,
} from "../backend.js";
import {
  AccessTokenRecord,
  OAuthStore,
  RefreshTokenRecord,
} from "./oauth-store.js";

// Every token grants "mcp", the scope /mcp requires, whatever the client asked:
// clients may send no scope at all or only offline_access (ChatGPT)
export const MCP_SCOPE = "mcp";

function withMcpScope(scopes?: string[]) {
  return [...new Set([MCP_SCOPE, ...(scopes ?? [])])];
}

// What the authorization page shows as the destination of the data: the host
// for web redirects (claude.ai, localhost:33418), scheme and host for app
// schemes (cursor://anysphere.cursor-retrieval)
export function redirectHostOf(redirectUri: string) {
  const url = new URL(redirectUri);
  return url.protocol === "https:" || url.protocol === "http:"
    ? url.host
    : `${url.protocol}//${url.host}`;
}

export class UnipiazzaOAuthProvider implements OAuthServerProvider {
  constructor(
    private readonly store: OAuthStore,
    private readonly publicBaseUrl: URL,
  ) {}

  get clientsStore() {
    return {
      getClient: (clientId: string) => this.store.getClient(clientId),
      registerClient: (client: OAuthClientInformationFull) =>
        this.store.registerClient(client),
    };
  }

  async authorize(
    client: OAuthClientInformationFull,
    params: AuthorizationParams,
    res: any,
  ): Promise<void> {
    const returnToUrl = new URL(
      `/oauth/authorize/complete/pending`,
      this.publicBaseUrl,
    );
    const upstreamAuth = await initBackendAuthSession({
      returnTo: returnToUrl.href,
      client: client.client_name,
      redirectHost: redirectHostOf(params.redirectUri),
      bind: true,
    });
    const pending = await this.store.createPendingAuthorization({
      clientId: client.client_id,
      redirectUri: params.redirectUri,
      state: params.state,
      scopes: withMcpScope(params.scopes),
      resource: params.resource?.href,
      codeChallenge: params.codeChallenge,
      backendSessionId: upstreamAuth.session_id,
      authUrl: upstreamAuth.auth_url,
    });

    const authUrl = new URL(upstreamAuth.auth_url);
    authUrl.searchParams.set(
      "return_to",
      new URL(`/oauth/authorize/complete/${pending.id}`, this.publicBaseUrl).href,
    );

    res.redirect(authUrl.toString());
  }

  async challengeForAuthorizationCode(
    client: OAuthClientInformationFull,
    authorizationCode: string,
  ): Promise<string> {
    const record = await this.store.getAuthorizationCode(authorizationCode);

    if (!record || record.clientId !== client.client_id) {
      throw new InvalidGrantError("Invalid authorization code");
    }
    return record.codeChallenge;
  }

  async exchangeAuthorizationCode(
    client: OAuthClientInformationFull,
    authorizationCode: string,
    _codeVerifier?: string,
    redirectUri?: string,
    resource?: URL,
  ) {
    const record = await this.store.consumeAuthorizationCode(authorizationCode);

    if (!record || record.clientId !== client.client_id) {
      throw new InvalidGrantError("Invalid authorization code");
    }

    if (redirectUri && redirectUri !== record.redirectUri) {
      throw new InvalidGrantError("redirect_uri does not match");
    }

    if (resource?.href && resource.href !== record.resource) {
      throw new InvalidRequestError("resource does not match");
    }

    const accessToken = await this.store.createAccessToken({
      clientId: record.clientId,
      scopes: record.scopes,
      resource: record.resource,
      apiKey: record.apiKey,
    });
    const refreshToken = await this.store.createRefreshToken({
      clientId: record.clientId,
      scopes: record.scopes,
      resource: record.resource,
      apiKey: record.apiKey,
    });

    return {
      access_token: accessToken.token,
      token_type: "Bearer",
      expires_in: Math.max(
        1,
        Math.floor((accessToken.expiresAt - Date.now()) / 1000),
      ),
      scope: record.scopes.join(" "),
      refresh_token: refreshToken.token,
    };
  }

  async exchangeRefreshToken(
    client: OAuthClientInformationFull,
    refreshToken: string,
    scopes?: string[],
    resource?: URL,
  ) {
    const record = await this.store.getRefreshToken(refreshToken);

    if (!record || record.clientId !== client.client_id) {
      throw new InvalidGrantError("Invalid refresh token");
    }

    if (resource?.href && resource.href !== record.resource) {
      throw new InvalidRequestError("resource does not match");
    }

    // A revoked or expired partner key ends the OAuth grant: the client has to
    // log in again instead of refreshing into failing tool calls
    if (!(await isApiKeyValid(record.apiKey))) {
      throw new InvalidGrantError("Unipiazza access revoked or expired");
    }

    const nextScopes = withMcpScope(scopes && scopes.length > 0 ? scopes : record.scopes);
    // Sliding expiry: a client in use never has to log in again
    await this.store.renewRefreshToken(record);

    const accessToken = await this.store.createAccessToken({
      clientId: record.clientId,
      scopes: nextScopes,
      resource: record.resource,
      apiKey: record.apiKey,
    });

    return {
      access_token: accessToken.token,
      token_type: "Bearer",
      expires_in: Math.max(
        1,
        Math.floor((accessToken.expiresAt - Date.now()) / 1000),
      ),
      scope: nextScopes.join(" "),
      refresh_token: refreshToken,
    };
  }

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const accessToken = await this.store.getAccessToken(token);
    if (!accessToken) {
      throw new InvalidTokenError("Invalid access token");
    }

    return this.toAuthInfo(accessToken);
  }

  // Reached through the redirect of the partner app after "Autorizza", with the
  // completion code the backend gave only to the browser that authorized: the
  // link alone (session and request id) does not finish the login
  async completePendingAuthorization(requestId: string, completion?: string) {
    const pending = await this.store.getPendingAuthorization(requestId);
    if (!pending) {
      return { status: "error" as const, message: "Sessione di autorizzazione scaduta: riavvia il collegamento dal tuo assistente." };
    }
    if (!completion) {
      return { status: "error" as const, message: "Autorizzazione non completata: conferma dalla pagina Unipiazza." };
    }

    let poll;
    try {
      poll = await pollBackendAuthSession(pending.backendSessionId, completion);
    } catch (error) {
      if (error instanceof BackendError && (error.status === 403 || error.status === 404)) {
        return { status: "error" as const, message: "Autorizzazione non valida o scaduta: riavvia il collegamento dal tuo assistente." };
      }
      throw error;
    }
    if (poll.status === "pending") {
      return { status: "error" as const, message: "Autorizzazione non completata: conferma dalla pagina Unipiazza." };
    }

    const authCode = await this.store.createAuthorizationCode({
      clientId: pending.clientId,
      redirectUri: pending.redirectUri,
      state: pending.state,
      scopes: pending.scopes,
      resource: pending.resource,
      codeChallenge: pending.codeChallenge,
      apiKey: poll.api_key,
    });
    await this.store.consumePendingAuthorization(requestId);

    const redirectUrl = new URL(pending.redirectUri);
    redirectUrl.searchParams.set("code", authCode.code);
    if (pending.state) {
      redirectUrl.searchParams.set("state", pending.state);
    }

    return {
      status: "complete" as const,
      redirectUrl: redirectUrl.href,
    };
  }

  private toAuthInfo(record: AccessTokenRecord | RefreshTokenRecord): AuthInfo {
    return {
      token: record.token,
      clientId: record.clientId,
      scopes: record.scopes,
      expiresAt: Math.floor(record.expiresAt / 1000),
      resource: record.resource ? new URL(record.resource) : undefined,
      // The partner API key the OAuth token stands for, used toward the backend
      extra: { apiKey: record.apiKey },
    };
  }
}
