import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackendError, callTool, clearCatalogCache, getCatalog, isApiKeyValid } from "../src/backend.ts";

const fetchMock = vi.fn();

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("backend client", () => {
  beforeEach(() => {
    clearCatalogCache();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("fetches the public catalog once and caches it", async () => {
    fetchMock.mockImplementation(async () => jsonResponse(200, { tools: [], prompts: [] }));

    await getCatalog();
    await getCatalog();

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/api\/partner\/mcp\/tools$/);
    expect(init.headers.Authorization).toBeUndefined();
  });

  it("posts tool arguments with the partner key and client name", async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { result: { ok: true } }));

    const result = await callTool("unp_key", "get_stats", { shop_ids: ["s1"] }, "Claude-User");

    expect(result).toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/api\/partner\/mcp\/tools\/get_stats$/);
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({
      Authorization: "Bearer unp_key",
      "X-MCP-Client": "Claude-User",
    });
    expect(JSON.parse(init.body)).toEqual({ shop_ids: ["s1"] });
  });

  it("turns backend errors into BackendError with the backend message", async () => {
    fetchMock.mockResolvedValue(jsonResponse(412, { msg: "Specifica shop_ids", error: true }));

    const error = await callTool("unp_key", "get_stats", {}).catch((e) => e);

    expect(error).toBeInstanceOf(BackendError);
    expect(error.status).toBe(412);
    expect(error.message).toBe("Specifica shop_ids");
  });

  it("gives up on a backend that does not answer within 30 seconds", async () => {
    fetchMock.mockRejectedValue(new DOMException("The operation timed out.", "TimeoutError"));

    const error = await callTool("unp_key", "get_stats", {}).catch((e) => e);

    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
    expect(error).toBeInstanceOf(BackendError);
    expect(error.status).toBe(504);
    // A slow backend is not a revoked key
    expect(await isApiKeyValid("unp_key")).toBe(true);
  });

  it("treats only 401 and 403 as an invalid partner key", async () => {
    fetchMock.mockImplementation(async () => jsonResponse(200, { valid: true }));
    expect(await isApiKeyValid("unp_key")).toBe(true);
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer unp_key");

    fetchMock.mockImplementation(async () => jsonResponse(401, { msg: "Unauthorized" }));
    expect(await isApiKeyValid("unp_key")).toBe(false);

    fetchMock.mockImplementation(async () => jsonResponse(503, {}));
    expect(await isApiKeyValid("unp_key")).toBe(true);

    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    expect(await isApiKeyValid("unp_key")).toBe(true);
  });
});
