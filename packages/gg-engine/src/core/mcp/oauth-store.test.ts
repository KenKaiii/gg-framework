import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { McpOAuthStore } from "./oauth-store.js";
import { auth } from "@modelcontextprotocol/client";
import { McpOAuthProvider, mcpOAuthRedirectUrl } from "./oauth-provider.js";

describe("McpOAuthStore", () => {
  let dir: string;
  let file: string;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "gg-mcp-auth-"));
    file = path.join(dir, "mcp-auth.json");
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("uses a pre-registered client, its secret and callback port for sign-in", async () => {
    const store = new McpOAuthStore(file);
    await store.patch("s", { tokens: { access_token: "old", token_type: "bearer" } });
    await store.setClient("s", "cid", "shh");
    const provider = new McpOAuthProvider({
      serverName: "s",
      store,
      clientId: "cid",
      callbackPort: 8080,
    });
    expect(await provider.clientInformation()).toEqual({ client_id: "cid", client_secret: "shh" });
    expect(await provider.tokens()).toBeUndefined();
    expect(provider.redirectUrl).toBe(mcpOAuthRedirectUrl(8080));
    expect(provider.redirectUrl).toContain(":8080/");
    // A configured client id wins over a stale dynamic registration.
    await store.patch("s", { clientInformation: { client_id: "dyn" } as never });
    expect(await provider.clientInformation()).toEqual({ client_id: "cid" });
  });

  it("returns an empty entry for an unknown server", async () => {
    const store = new McpOAuthStore(file);
    expect(await store.get("nope")).toEqual({});
    expect(await store.hasTokens("nope")).toBe(false);
  });

  it("patches and merges entries per server without clobbering others", async () => {
    const store = new McpOAuthStore(file);
    await store.patch("a", { state: "s1" });
    await store.patch("a", { codeVerifier: "v1" });
    await store.patch("b", { state: "s2" });

    expect(await store.get("a")).toEqual({ state: "s1", codeVerifier: "v1" });
    expect(await store.get("b")).toEqual({ state: "s2" });
  });

  it("reports tokens once saved and clears them on logout", async () => {
    const store = new McpOAuthStore(file);
    await store.patch("canva", {
      tokens: { access_token: "tok", token_type: "Bearer" },
    });
    expect(await store.hasTokens("canva")).toBe(true);

    await store.clear("canva");
    expect(await store.hasTokens("canva")).toBe(false);
    expect(await store.get("canva")).toEqual({});
  });

  it("persists across fresh store instances (separate sidecars)", async () => {
    await new McpOAuthStore(file).patch("x", { state: "shared" });
    expect(await new McpOAuthStore(file).get("x")).toEqual({ state: "shared" });
  });
});

describe("McpOAuthProvider", () => {
  let dir: string;
  let store: McpOAuthStore;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "gg-mcp-prov-"));
    store = new McpOAuthStore(path.join(dir, "mcp-auth.json"));
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("advertises the fixed loopback redirect URI in client metadata", () => {
    const p = new McpOAuthProvider({ serverName: "canva", store });
    expect(p.redirectUrl).toBe(mcpOAuthRedirectUrl());
    expect(p.clientMetadata.redirect_uris).toEqual([mcpOAuthRedirectUrl()]);
    expect(p.clientMetadata.token_endpoint_auth_method).toBe("none");
    expect(p.clientMetadata.grant_types).toContain("refresh_token");
  });

  it("generates a stable CSRF state and persists it", async () => {
    const p = new McpOAuthProvider({ serverName: "canva", store });
    const s1 = await p.state();
    const s2 = await p.state();
    expect(s1).toBe(s2);
    expect((await store.get("canva")).state).toBe(s1);
  });

  it("does NOT open a browser when no onRedirect is supplied (non-interactive)", () => {
    const p = new McpOAuthProvider({ serverName: "canva", store });
    // Should be a no-op (no throw, nothing to observe) — background connects rely on this.
    expect(() => p.redirectToAuthorization(new URL("https://example.com/authorize"))).not.toThrow();
  });

  it("invokes onRedirect with the authorize URL for interactive login", () => {
    let seen: URL | undefined;
    const p = new McpOAuthProvider({
      serverName: "canva",
      store,
      onRedirect: (url) => (seen = url),
    });
    p.redirectToAuthorization(new URL("https://mcp.canva.com/authorize?x=1"));
    expect(seen?.toString()).toBe("https://mcp.canva.com/authorize?x=1");
  });

  it("round-trips the PKCE code verifier", async () => {
    const p = new McpOAuthProvider({ serverName: "canva", store });
    await p.saveCodeVerifier("verifier-123");
    expect(await p.codeVerifier()).toBe("verifier-123");
  });

  it("throws a clear error when no code verifier is saved", async () => {
    const p = new McpOAuthProvider({ serverName: "canva", store });
    await expect(p.codeVerifier()).rejects.toThrow(/code verifier/i);
  });

  it("uses a host-supplied client secret with client_secret_post and never stores it", async () => {
    const p = new McpOAuthProvider({
      serverName: "gmail",
      store,
      clientId: "cid",
      clientSecret: "shh",
    });
    expect(p.clientMetadata.token_endpoint_auth_method).toBe("client_secret_post");
    expect(await p.clientInformation()).toEqual({
      client_id: "cid",
      client_secret: "shh",
      token_endpoint_auth_method: "client_secret_post",
    });
    // The SDK saves back what it was given, stamped with the issuer.
    await p.saveClientInformation({
      ...(await p.clientInformation())!,
      issuer: "https://accounts.google.com",
    } as never);
    expect((await store.get("gmail")).clientInformation).toEqual({
      client_id: "cid",
      issuer: "https://accounts.google.com",
    });
    // …and the secret comes back from the host on the next read.
    expect(await p.clientInformation()).toEqual({
      client_id: "cid",
      client_secret: "shh",
      token_endpoint_auth_method: "client_secret_post",
      issuer: "https://accounts.google.com",
    });
  });

  it("ignores a client secret without a client id", async () => {
    const p = new McpOAuthProvider({ serverName: "s", store, clientSecret: "shh" });
    expect(p.clientMetadata.token_endpoint_auth_method).toBe("none");
    expect(await p.clientInformation()).toBeUndefined();
  });

  it("puts the configured scope on the authorize URL", () => {
    let seen: URL | undefined;
    const p = new McpOAuthProvider({
      serverName: "gmail",
      store,
      scope: "a b",
      onRedirect: (url) => (seen = url),
    });
    expect(p.clientMetadata.scope).toBe("a b");
    p.redirectToAuthorization(new URL("https://auth.example/authorize?scope=everything&x=1"));
    expect(seen?.searchParams.get("scope")).toBe("a b");
    expect(seen?.searchParams.get("x")).toBe("1");
  });

  it("signs in a pre-registered client end to end: configured scope, secret in the POST body", async () => {
    // Long and distinctive: the random state and code verifier on disk and in
    // the URL can contain any short string by chance.
    const SECRET = "client-secret-never-on-disk";
    const SCOPE =
      "https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.compose";
    const serverUrl = new URL("https://mcp.example/mcp/v1");
    const issuer = "https://accounts.example";
    const tokenRequests: { body: URLSearchParams; authorization: string | null }[] = [];
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
    const fetchFn = async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.pathname.startsWith("/.well-known/oauth-protected-resource")) {
        return json({
          resource: "https://mcp.example/mcp/v1",
          authorization_servers: [issuer],
          // The server advertises more than the client is set up for.
          scopes_supported: [...SCOPE.split(" "), "https://mail.google.com/"],
        });
      }
      if (url.origin === issuer && url.pathname.startsWith("/.well-known/")) {
        return json({
          issuer,
          authorization_endpoint: `${issuer}/authorize`,
          token_endpoint: `${issuer}/token`,
          response_types_supported: ["code"],
          code_challenge_methods_supported: ["S256"],
          token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post"],
        });
      }
      if (url.href === `${issuer}/token`) {
        tokenRequests.push({
          body: new URLSearchParams(String(init?.body)),
          authorization: new Headers(init?.headers).get("authorization"),
        });
        return json({ access_token: "at", token_type: "Bearer", refresh_token: "rt" });
      }
      return new Response("not found", { status: 404 });
    };

    let authorizeUrl: URL | undefined;
    const p = new McpOAuthProvider({
      serverName: "gmail",
      store,
      clientId: "cid.apps.googleusercontent.com",
      clientSecret: SECRET,
      scope: SCOPE,
      onRedirect: (url) => (authorizeUrl = url),
    });

    expect(await auth(p, { serverUrl, fetchFn })).toBe("REDIRECT");
    expect(authorizeUrl?.searchParams.get("client_id")).toBe("cid.apps.googleusercontent.com");
    expect(authorizeUrl?.searchParams.get("scope")).toBe(SCOPE);
    expect(authorizeUrl?.toString()).not.toContain(SECRET);

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(await auth(p, { serverUrl, authorizationCode: "the-code", fetchFn })).toBe(
        "AUTHORIZED",
      );
    } finally {
      warn.mockRestore();
    }
    expect(tokenRequests).toHaveLength(1);
    const [req] = tokenRequests;
    expect(req!.authorization).toBeNull(); // not client_secret_basic
    expect(req!.body.get("client_id")).toBe("cid.apps.googleusercontent.com");
    expect(req!.body.get("client_secret")).toBe(SECRET);
    expect(req!.body.get("code")).toBe("the-code");
    expect((await p.tokens())?.access_token).toBe("at");

    const onDisk = await fs.readFile(path.join(dir, "mcp-auth.json"), "utf-8");
    expect(onDisk).not.toContain(SECRET);
  });
});
