import { beforeEach, describe, expect, it, vi } from "vitest";
import { InvalidGrantError } from "@modelcontextprotocol/sdk/server/auth/errors.js";

const {
  initBackendAuthSessionMock,
  pollBackendAuthSessionMock,
  isApiKeyValidMock,
} = vi.hoisted(() => ({
  isApiKeyValidMock: vi.fn(),
  initBackendAuthSessionMock: vi.fn(),
  pollBackendAuthSessionMock: vi.fn(),
}));

vi.mock("../src/backend.js", () => ({
  initBackendAuthSession: initBackendAuthSessionMock,
  pollBackendAuthSession: pollBackendAuthSessionMock,
  isApiKeyValid: isApiKeyValidMock,
}));

describe("remote OAuth provider", () => {
  beforeEach(() => {
    initBackendAuthSessionMock.mockReset();
    pollBackendAuthSessionMock.mockReset();
  });

  it("redirects authorize requests to the Unipiazza auth flow with a return_to URL", async () => {
    initBackendAuthSessionMock.mockResolvedValue({
      session_id: "backend-session",
      auth_url: "https://partner.example.test/mcp-auth?session=backend-session",
    });

    const { InMemoryOAuthStore } = await import("../src/auth/oauth-store.ts");
    const { UnipiazzaOAuthProvider } = await import(
      "../src/auth/oauth-provider.ts"
    );

    const store = new InMemoryOAuthStore();
    const provider = new UnipiazzaOAuthProvider(
      store,
      new URL("https://mcp.example.test"),
    );

    let redirectUrl = "";

    await provider.authorize(
      {
        client_id: "client-1",
        redirect_uris: [new URL("https://client.example.test/callback")],
        token_endpoint_auth_method: "none",
      },
      {
        codeChallenge: "challenge",
        redirectUri: "https://client.example.test/callback",
        state: "state-1",
        scopes: ["mcp"],
      },
      {
        redirect(url: string) {
          redirectUrl = url;
        },
      } as never,
    );

    expect(initBackendAuthSessionMock).toHaveBeenCalledOnce();
    expect(redirectUrl).toContain(
      "https://partner.example.test/mcp-auth?session=backend-session",
    );
    expect(redirectUrl).toContain(
      encodeURIComponent("https://mcp.example.test/oauth/authorize/complete/"),
    );
  });

  it("always grants the mcp scope and forwards the client name to the backend", async () => {
    initBackendAuthSessionMock.mockResolvedValue({
      session_id: "backend-session",
      auth_url: "https://partner.example.test/mcp-auth?session=backend-session",
    });

    const { InMemoryOAuthStore } = await import("../src/auth/oauth-store.ts");
    const { UnipiazzaOAuthProvider } = await import("../src/auth/oauth-provider.ts");
    const store = new InMemoryOAuthStore();
    const createPendingSpy = vi.spyOn(store, "createPendingAuthorization");
    const provider = new UnipiazzaOAuthProvider(store, new URL("https://mcp.example.test"));

    for (const scopes of [[], ["offline_access"]]) {
      await provider.authorize(
        {
          client_id: "client-1",
          client_name: "ChatGPT",
          redirect_uris: [new URL("https://client.example.test/callback")],
          token_endpoint_auth_method: "none",
        },
        { codeChallenge: "challenge", redirectUri: "https://client.example.test/callback", scopes },
        { redirect() {} },
      );
      expect(createPendingSpy.mock.lastCall?.[0].scopes).toContain("mcp");
    }

    expect(initBackendAuthSessionMock).toHaveBeenCalledWith(
      "https://mcp.example.test/oauth/authorize/complete/pending",
      "ChatGPT",
    );
  });

  it("completes a pending authorization by turning the backend api key into an auth code", async () => {
    pollBackendAuthSessionMock.mockResolvedValue({
      status: "complete",
      api_key: "unp_backend_key",
    });

    const { InMemoryOAuthStore } = await import("../src/auth/oauth-store.ts");
    const { UnipiazzaOAuthProvider } = await import(
      "../src/auth/oauth-provider.ts"
    );

    const store = new InMemoryOAuthStore();
    const provider = new UnipiazzaOAuthProvider(
      store,
      new URL("https://mcp.example.test"),
    );
    const pending = await store.createPendingAuthorization({
      clientId: "client-1",
      redirectUri: "https://client.example.test/callback",
      state: "state-1",
      scopes: ["mcp"],
      resource: "https://mcp.example.test/mcp",
      codeChallenge: "challenge",
      backendSessionId: "backend-session",
      authUrl: "https://partner.example.test/mcp-auth?session=backend-session",
    });

    const result = await provider.completePendingAuthorization(pending.id);

    expect(result.status).toBe("complete");
    expect(result.redirectUrl).toContain("https://client.example.test/callback");
    expect(result.redirectUrl).toContain("code=");
    expect(result.redirectUrl).toContain("state=state-1");
  });

  it("exchanges auth codes for opaque OAuth access tokens and verifies them", async () => {
    const { InMemoryOAuthStore } = await import("../src/auth/oauth-store.ts");
    const { UnipiazzaOAuthProvider } = await import(
      "../src/auth/oauth-provider.ts"
    );

    const store = new InMemoryOAuthStore();
    const provider = new UnipiazzaOAuthProvider(
      store,
      new URL("https://mcp.example.test"),
    );
    const code = await store.createAuthorizationCode({
      clientId: "client-1",
      redirectUri: "https://client.example.test/callback",
      state: "state-1",
      scopes: ["mcp"],
      resource: "https://mcp.example.test/mcp",
      codeChallenge: "challenge",
      apiKey: "unp_backend_key",
    });

    const tokens = await provider.exchangeAuthorizationCode(
      {
        client_id: "client-1",
        redirect_uris: [new URL("https://client.example.test/callback")],
        token_endpoint_auth_method: "none",
      },
      code.code,
      "verifier",
      "https://client.example.test/callback",
      new URL("https://mcp.example.test/mcp"),
    );

    expect(tokens.token_type).toBe("Bearer");
    expect(tokens.access_token).not.toBe("unp_backend_key");

    const authInfo = await provider.verifyAccessToken(tokens.access_token);

    expect(authInfo.clientId).toBe("client-1");
    expect(authInfo.scopes).toEqual(["mcp"]);
    expect(authInfo.extra).toEqual({ apiKey: "unp_backend_key" });
  });

  it("rejects raw partner API keys as bearer tokens", async () => {
    const { InMemoryOAuthStore } = await import("../src/auth/oauth-store.ts");
    const { UnipiazzaOAuthProvider } = await import(
      "../src/auth/oauth-provider.ts"
    );

    const provider = new UnipiazzaOAuthProvider(
      new InMemoryOAuthStore(),
      new URL("https://mcp.example.test"),
    );

    await expect(provider.verifyAccessToken("unp_legacy_key")).rejects.toThrow(
      "Invalid access token",
    );
  });

  it("refreshes only while the partner key is still valid", async () => {
    const { InMemoryOAuthStore } = await import("../src/auth/oauth-store.ts");
    const { UnipiazzaOAuthProvider } = await import("../src/auth/oauth-provider.ts");
    const store = new InMemoryOAuthStore();
    const provider = new UnipiazzaOAuthProvider(store, new URL("https://mcp.example.test"));
    const refresh = await store.createRefreshToken({
      clientId: "client-1",
      scopes: ["mcp"],
      resource: "https://mcp.example.test/mcp",
      apiKey: "unp_backend_key",
    });
    const client = {
      client_id: "client-1",
      redirect_uris: [new URL("https://client.example.test/callback")],
      token_endpoint_auth_method: "none",
    };

    isApiKeyValidMock.mockResolvedValue(true);
    const tokens = await provider.exchangeRefreshToken(client, refresh.token);
    expect(tokens.access_token).toEqual(expect.any(String));
    expect(isApiKeyValidMock).toHaveBeenCalledWith("unp_backend_key");

    isApiKeyValidMock.mockResolvedValue(false);
    await expect(provider.exchangeRefreshToken(client, refresh.token)).rejects.toBeInstanceOf(
      InvalidGrantError,
    );
  });

  it("returns invalid_grant semantics for unknown refresh tokens", async () => {
    const { InMemoryOAuthStore } = await import("../src/auth/oauth-store.ts");
    const { UnipiazzaOAuthProvider } = await import(
      "../src/auth/oauth-provider.ts"
    );

    const provider = new UnipiazzaOAuthProvider(
      new InMemoryOAuthStore(),
      new URL("https://mcp.example.test"),
    );

    await expect(
      provider.exchangeRefreshToken(
        {
          client_id: "client-1",
          redirect_uris: [new URL("https://client.example.test/callback")],
          token_endpoint_auth_method: "none",
        },
        "missing-refresh-token",
      ),
    ).rejects.toBeInstanceOf(InvalidGrantError);
  });
});
