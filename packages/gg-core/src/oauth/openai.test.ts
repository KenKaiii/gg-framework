import crypto from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { configureAppIdentity, resetAppIdentity } from "@kenkaiiii/gg-ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CHATGPT_PLAN_BASE_URL,
  ChatGPTPlanNotEnabledError,
  ChatGPTSignInError,
  getChatGPTHostId,
  loginChatGPT,
  refreshChatGPTToken,
  revokeChatGPTSignIn,
  savedChatGPTAccounts,
} from "./openai.js";
import type { OAuthLoginCallbacks } from "./types.js";

const originalFetch = globalThis.fetch;
const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const KID = "test-key";
const PLAN_SCOPES = "chatgpt.tokens.use.direct email offline_access openid profile resource.invoke";

function signIdToken(claims: Record<string, unknown>, key = privateKey): string {
  const header = Buffer.from(JSON.stringify({ alg: "RS256", kid: KID })).toString("base64url");
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signature = crypto.sign("RSA-SHA256", Buffer.from(`${header}.${payload}`), key);
  return `${header}.${payload}.${signature.toString("base64url")}`;
}

interface FakeAuthServer {
  fetch: ReturnType<typeof vi.fn>;
  /** Form bodies posted to each endpoint path. */
  posts: Map<string, URLSearchParams[]>;
}

/** OpenAI's auth server: JWKS, token and revoke endpoints. The ID token echoes the nonce. */
function fakeAuthServer(opts: {
  scope?: string;
  idTokenClaims?: (nonce: string) => Record<string, unknown>;
  /** How many code exchanges to refuse with `invalid_grant` before accepting. */
  refuseExchanges?: number;
}): { server: FakeAuthServer; setNonce: (nonce: string) => void } {
  let nonce = "";
  const posts = new Map<string, URLSearchParams[]>();
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname === "/.well-known/jwks.json") {
      const jwk = { ...publicKey.export({ format: "jwk" }), kid: KID, alg: "RS256" };
      return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
    }
    const form = new URLSearchParams(String(init?.body ?? ""));
    posts.set(url.pathname, [...(posts.get(url.pathname) ?? []), form]);
    if (url.pathname === "/api/accounts/oauth/revoke") return new Response("", { status: 200 });
    if (form.get("grant_type") === "authorization_code") {
      const exchanges = posts.get(url.pathname)!.length;
      if (exchanges <= (opts.refuseExchanges ?? 0)) {
        return new Response(JSON.stringify({ error: "invalid_grant" }, null, 2), { status: 400 });
      }
    }
    const clientId = form.get("client_id")!;
    const claims = opts.idTokenClaims?.(nonce) ?? {
      iss: "https://auth.openai.com",
      aud: clientId,
      sub: "user-sub-1",
      exp: Math.floor(Date.now() / 1000) + 3600,
      nonce,
    };
    return new Response(
      JSON.stringify({
        access_token: "plan-access",
        refresh_token: "plan-refresh",
        id_token: signIdToken(claims),
        expires_in: 3600,
        scope: opts.scope ?? PLAN_SCOPES,
      }),
      { status: 200 },
    );
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return { server: { fetch: fetchMock, posts }, setNonce: (n) => (nonce = n) };
}

/** Paste the callback URL the browser would land on, built from the opened authorize URL. */
function pasteCallbacks(
  query: (auth: URL) => string,
  setNonce: (nonce: string) => void,
): {
  callbacks: OAuthLoginCallbacks;
  authUrl: () => URL;
  authUrls: URL[];
  prompts: string[];
  statuses: string[];
} {
  let opened: URL | undefined;
  const authUrls: URL[] = [];
  const prompts: string[] = [];
  const statuses: string[] = [];
  return {
    prompts,
    statuses,
    authUrls,
    authUrl: () => opened!,
    callbacks: {
      onOpenUrl: (url) => {
        opened = new URL(url);
        authUrls.push(opened);
        setNonce(opened.searchParams.get("nonce")!);
      },
      onStatus: (message) => {
        statuses.push(message);
      },
      onPromptCode: async (message) => {
        prompts.push(message);
        return `${opened!.searchParams.get("redirect_uri")}?${query(opened!)}`;
      },
    },
  };
}

let dir: string;
let files: { hostIdFile: string; registrationFile: string };

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "gg-chatgpt-signin-"));
  files = {
    hostIdFile: path.join(dir, "openai-host-id"),
    registrationFile: path.join(dir, "openai-chatgpt-client.json"),
  };
});

afterEach(async () => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
  await fs.rm(dir, { recursive: true, force: true });
});

const firstRegistration = (auth: URL) =>
  `code=abc123&state=${auth.searchParams.get("state")}&client_id=oaiapp_issued&scope=${encodeURIComponent(PLAN_SCOPES)}`;

describe("Continue with ChatGPT", () => {
  it("registers GG Coder on first sign-in and saves the issued client", async () => {
    const { server, setNonce } = fakeAuthServer({});
    const holder = pasteCallbacks(firstRegistration, setNonce);

    const creds = await loginChatGPT(holder.callbacks, files);

    const auth = holder.authUrl();
    expect(auth.origin + auth.pathname).toBe("https://auth.openai.com/api/accounts/authorize");
    expect(auth.searchParams.get("client_id")).toBe("dynamic_agent_client");
    expect(auth.searchParams.get("agent_name_hint")).toBe("GG Coder");
    expect(auth.searchParams.get("ext_agent_host_id")).toMatch(/^urn:uuid:/);
    expect(auth.searchParams.get("scope")).toContain("chatgpt.tokens.use.direct");
    expect(auth.searchParams.get("resource")).toBe("https://api.openai.com/v1");
    expect(auth.searchParams.get("redirect_uri")).toMatch(
      /^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/,
    );
    // No Codex identity anywhere.
    expect(auth.toString()).not.toMatch(/codex|originator/);

    const exchange = server.posts.get("/api/accounts/oauth/token")![0]!;
    expect(exchange.get("client_id")).toBe("oaiapp_issued");
    expect(exchange.get("resource")).toBe("https://api.openai.com/v1");
    expect(exchange.get("redirect_uri")).toBe(auth.searchParams.get("redirect_uri"));

    expect(creds).toMatchObject({
      accessToken: "plan-access",
      refreshToken: "plan-refresh",
      accountId: "user-sub-1",
      clientId: "oaiapp_issued",
      baseUrl: CHATGPT_PLAN_BASE_URL,
    });
    expect(creds.scopes).toContain("chatgpt.tokens.use.direct");
    expect(JSON.parse(await fs.readFile(files.registrationFile, "utf-8"))).toEqual({
      registrations: [
        { clientId: "oaiapp_issued", subject: "user-sub-1", usedAt: expect.any(Number) },
      ],
    });
  }, 20_000);

  it("registers under the configured app name", async () => {
    configureAppIdentity({ name: "Acme" });
    try {
      const { setNonce } = fakeAuthServer({});
      const holder = pasteCallbacks(firstRegistration, setNonce);
      await loginChatGPT(holder.callbacks, files);
      expect(holder.authUrl().searchParams.get("agent_name_hint")).toBe("Acme");
    } finally {
      resetAppIdentity();
    }
  }, 20_000);

  it("reuses the issued client and host ID on a later sign-in", async () => {
    const first = fakeAuthServer({});
    const one = pasteCallbacks(firstRegistration, first.setNonce);
    const firstCreds = await loginChatGPT(one.callbacks, files);

    const second = fakeAuthServer({});
    const two = pasteCallbacks(
      (auth) => `code=def456&state=${auth.searchParams.get("state")}`,
      second.setNonce,
    );
    await loginChatGPT(two.callbacks, { ...files, previous: firstCreds });

    const auth = two.authUrl();
    expect(auth.searchParams.get("client_id")).toBe("oaiapp_issued");
    expect(auth.searchParams.get("agent_name_hint")).toBeNull();
    expect(auth.searchParams.get("id_token_hint")).toBe(firstCreds.idToken);
    expect(auth.searchParams.get("ext_agent_host_id")).toBe(
      one.authUrl().searchParams.get("ext_agent_host_id"),
    );
    expect(second.server.posts.get("/api/accounts/oauth/token")![0]!.get("client_id")).toBe(
      "oaiapp_issued",
    );
  }, 20_000);

  it("fails with a clear choice when plan use wasn't granted, and revokes the session", async () => {
    const { server, setNonce } = fakeAuthServer({ scope: "openid profile email offline_access" });
    const holder = pasteCallbacks(firstRegistration, setNonce);

    await expect(loginChatGPT(holder.callbacks, files)).rejects.toThrow(ChatGPTPlanNotEnabledError);
    await expect(fs.stat(files.registrationFile)).rejects.toThrow();
    expect(server.posts.get("/api/accounts/oauth/revoke")).toHaveLength(1);
  }, 20_000);

  it("treats a declined consent as plan use not enabled", async () => {
    const { setNonce } = fakeAuthServer({});
    const holder = pasteCallbacks(
      (auth) => `error=access_denied&state=${auth.searchParams.get("state")}`,
      setNonce,
    );
    await expect(loginChatGPT(holder.callbacks, files)).rejects.toThrow(
      /Allow Use your ChatGPT plan, or add an OpenAI API key/,
    );
  }, 20_000);

  it("rejects an ID token with the wrong nonce or a forged signature", async () => {
    const wrongNonce = fakeAuthServer({
      idTokenClaims: () => ({
        iss: "https://auth.openai.com",
        aud: "oaiapp_issued",
        sub: "s",
        exp: Math.floor(Date.now() / 1000) + 3600,
        nonce: "someone-else",
      }),
    });
    await expect(
      loginChatGPT(pasteCallbacks(firstRegistration, wrongNonce.setNonce).callbacks, files),
    ).rejects.toThrow(/nonce/);

    const forged = fakeAuthServer({});
    const other = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
    forged.server.fetch.mockImplementation(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname === "/.well-known/jwks.json") {
        const jwk = { ...publicKey.export({ format: "jwk" }), kid: KID };
        return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          access_token: "a",
          refresh_token: "r",
          id_token: signIdToken({ sub: "s" }, other.privateKey),
          scope: PLAN_SCOPES,
        }),
        { status: 200 },
      );
    });
    await expect(
      loginChatGPT(pasteCallbacks(firstRegistration, forged.setNonce).callbacks, files),
    ).rejects.toThrow(/signature/);
  }, 20_000);

  it("treats an unfinished registration (no issued client) as incomplete", async () => {
    const { setNonce } = fakeAuthServer({});
    const holder = pasteCallbacks(
      (auth) => `code=abc123&state=${auth.searchParams.get("state")}`,
      setNonce,
    );
    await expect(loginChatGPT(holder.callbacks, files)).rejects.toThrow(/didn't finish/);
  }, 20_000);
});

// Regression for GitHub #156: "This app is only available to members of its
// workspace" on every sign-in once a registration from another account or
// workspace was saved. OpenAI binds an issued client to the workspace it was
// registered in and never redirects back from that page.
describe("Continue with ChatGPT across accounts and workspaces", () => {
  const withEmail =
    (email: string, sub = "user-sub-1") =>
    (nonce: string) => ({
      iss: "https://auth.openai.com",
      aud: "",
      sub,
      email,
      exp: Math.floor(Date.now() / 1000) + 3600,
      nonce,
    });
  const issued = (id: string) => (auth: URL) =>
    `code=abc&state=${auth.searchParams.get("state")}&client_id=${id}&scope=${encodeURIComponent(PLAN_SCOPES)}`;
  const returning = (auth: URL) => `code=def&state=${auth.searchParams.get("state")}`;
  /** The fake server's claims need the audience the exchange used. */
  const serverFor = (claims: (nonce: string) => Record<string, unknown>, client: string) =>
    fakeAuthServer({ idTokenClaims: (nonce) => ({ ...claims(nonce), aud: client }) });

  it("registers afresh for a different account or workspace and keeps both", async () => {
    const a = serverFor(withEmail("work@example.com"), "oaiapp_work");
    await loginChatGPT(pasteCallbacks(issued("oaiapp_work"), a.setNonce).callbacks, files);

    const b = serverFor(withEmail("me@example.com", "user-sub-2"), "oaiapp_personal");
    const two = pasteCallbacks(issued("oaiapp_personal"), b.setNonce);
    const creds = await loginChatGPT(two.callbacks, { ...files, newAccount: true });

    const auth = two.authUrl();
    expect(auth.searchParams.get("client_id")).toBe("dynamic_agent_client");
    expect(auth.searchParams.get("agent_name_hint")).toBe("GG Coder");
    expect(auth.searchParams.get("login_hint")).toBeNull();
    expect(creds.clientId).toBe("oaiapp_personal");
    const saved = JSON.parse(await fs.readFile(files.registrationFile, "utf-8"));
    expect(saved.registrations.map((r: { clientId: string }) => r.clientId)).toEqual([
      "oaiapp_personal",
      "oaiapp_work",
    ]);
  }, 20_000);

  it("reuses the current sign-in's own registration, not just the newest", async () => {
    const a = serverFor(withEmail("work@example.com"), "oaiapp_work");
    const work = await loginChatGPT(
      pasteCallbacks(issued("oaiapp_work"), a.setNonce).callbacks,
      files,
    );
    const b = serverFor(withEmail("me@example.com", "user-sub-2"), "oaiapp_personal");
    await loginChatGPT(pasteCallbacks(issued("oaiapp_personal"), b.setNonce).callbacks, {
      ...files,
      newAccount: true,
    });

    const c = serverFor(withEmail("work@example.com"), "oaiapp_work");
    const three = pasteCallbacks(returning, c.setNonce);
    await loginChatGPT(three.callbacks, { ...files, previous: work });

    const auth = three.authUrl();
    expect(auth.searchParams.get("client_id")).toBe("oaiapp_work");
    expect(auth.searchParams.get("id_token_hint")).toBe(work.idToken);
    expect(auth.searchParams.get("login_hint")).toBe("work@example.com");
  }, 20_000);

  it("pre-selects the last account on a fresh sign-in, without another account's ID token", async () => {
    const a = serverFor(withEmail("work@example.com"), "oaiapp_work");
    await loginChatGPT(pasteCallbacks(issued("oaiapp_work"), a.setNonce).callbacks, files);

    const b = serverFor(withEmail("work@example.com"), "oaiapp_work");
    const two = pasteCallbacks(returning, b.setNonce);
    await loginChatGPT(two.callbacks, files);

    const auth = two.authUrl();
    expect(auth.searchParams.get("client_id")).toBe("oaiapp_work");
    expect(auth.searchParams.get("login_hint")).toBe("work@example.com");
    expect(auth.searchParams.get("id_token_hint")).toBeNull();
  }, 20_000);

  it("still reads the older single-registration file", async () => {
    await fs.writeFile(
      files.registrationFile,
      JSON.stringify({ clientId: "oaiapp_old", subject: "user-sub-1" }),
    );
    const s = serverFor(withEmail("old@example.com"), "oaiapp_old");
    const holder = pasteCallbacks(returning, s.setNonce);
    await loginChatGPT(holder.callbacks, files);
    expect(holder.authUrl().searchParams.get("client_id")).toBe("oaiapp_old");
    expect(await savedChatGPTAccounts(files.registrationFile)).toEqual(["old@example.com"]);
  }, 20_000);

  it("drops only the registration that turned out to be another account's", async () => {
    const a = serverFor(withEmail("work@example.com"), "oaiapp_work");
    await loginChatGPT(pasteCallbacks(issued("oaiapp_work"), a.setNonce).callbacks, files);
    const b = serverFor(withEmail("me@example.com", "user-sub-2"), "oaiapp_personal");
    await loginChatGPT(pasteCallbacks(issued("oaiapp_personal"), b.setNonce).callbacks, {
      ...files,
      newAccount: true,
    });

    // The newest (personal) registration is reused, but a third account signs in.
    const c = serverFor(withEmail("other@example.com", "user-sub-3"), "oaiapp_personal");
    await expect(
      loginChatGPT(pasteCallbacks(returning, c.setNonce).callbacks, files),
    ).rejects.toThrow(/different account or workspace/);
    const saved = JSON.parse(await fs.readFile(files.registrationFile, "utf-8"));
    expect(saved.registrations.map((r: { clientId: string }) => r.clientId)).toEqual([
      "oaiapp_work",
    ]);
  }, 20_000);
});

// Regression for Roamies #17: `ChatGPT token exchange failed (400): { "error": "invalid_grant" }`.
describe("Continue with ChatGPT when OpenAI refuses the code", () => {
  it("authorizes once more with the issued app ID, then saves the registration", async () => {
    const { server, setNonce } = fakeAuthServer({ refuseExchanges: 1 });
    const holder = pasteCallbacks(firstRegistration, setNonce);

    const creds = await loginChatGPT(holder.callbacks, files);

    expect(holder.authUrls).toHaveLength(2);
    const [first, second] = holder.authUrls as [URL, URL];
    expect(first.searchParams.get("client_id")).toBe("dynamic_agent_client");
    expect(second.searchParams.get("client_id")).toBe("oaiapp_issued");
    expect(second.searchParams.get("agent_name_hint")).toBeNull();
    for (const fresh of ["state", "nonce", "code_challenge"]) {
      expect(second.searchParams.get(fresh)).not.toBe(first.searchParams.get(fresh));
    }
    expect(holder.statuses.at(-1)).toMatch(/once more/);

    const exchanges = server.posts.get("/api/accounts/oauth/token")!;
    expect(exchanges).toHaveLength(2);
    expect(exchanges[1]!.get("code_verifier")).not.toBe(exchanges[0]!.get("code_verifier"));
    expect(creds.clientId).toBe("oaiapp_issued");
    expect(JSON.parse(await fs.readFile(files.registrationFile, "utf-8"))).toEqual({
      registrations: [
        { clientId: "oaiapp_issued", subject: "user-sub-1", usedAt: expect.any(Number) },
      ],
    });
  }, 20_000);

  it("gives up after the second refusal with a typed error and no JSON in the message", async () => {
    const { server, setNonce } = fakeAuthServer({ refuseExchanges: 2 });
    const holder = pasteCallbacks(firstRegistration, setNonce);

    const err = await loginChatGPT(holder.callbacks, files).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ChatGPTSignInError);
    expect(err).toMatchObject({
      reason: "invalid_grant",
      status: 400,
      returning: false,
      retried: true,
    });
    expect((err as Error).message).toBe("ChatGPT token exchange failed (400): invalid_grant");
    expect((err as Error).message).not.toMatch(/[{}"]/);
    expect(holder.authUrls).toHaveLength(2);
    expect(server.posts.get("/api/accounts/oauth/token")).toHaveLength(2);
    await expect(fs.stat(files.registrationFile)).rejects.toThrow();
  }, 20_000);

  it("frees the callback port at once when the sign-in is cancelled", async () => {
    fakeAuthServer({});
    // A saved registration lets the listener take any free port, so this runs
    // even where the documented port is busy.
    await fs.writeFile(
      files.registrationFile,
      JSON.stringify({ clientId: "oaiapp_issued", subject: "user-sub-1" }),
    );
    const controller = new AbortController();
    let opened: (url: URL) => void = () => {};
    const authUrl = new Promise<URL>((resolve) => (opened = resolve));
    const login = loginChatGPT(
      {
        onOpenUrl: (url) => opened(new URL(url)),
        onStatus: () => {},
        onPromptCode: () => new Promise<string>(() => {}),
      },
      { ...files, signal: controller.signal },
    );
    const failure = login.catch((e: unknown) => e);
    const port = Number(new URL((await authUrl).searchParams.get("redirect_uri")!).port);

    const canBind = () =>
      new Promise<boolean>((resolve) => {
        const probe = http.createServer();
        probe.once("error", () => resolve(false));
        probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
      });
    expect(await canBind()).toBe(false);

    controller.abort();
    expect(await failure).toMatchObject({ name: "AbortError" });
    expect(await canBind()).toBe(true);
  }, 20_000);
});

describe("Continue with ChatGPT on a headless host", () => {
  // Regression for #20: the paste route is offered at once, not after the listener lapses.
  it("offers the paste prompt immediately", async () => {
    const { setNonce } = fakeAuthServer({});
    const startedAt = Date.now();
    const holder = pasteCallbacks(firstRegistration, setNonce);
    await loginChatGPT(holder.callbacks, files);
    expect(holder.prompts[0]).toContain("SSH/headless");
    expect(Date.now() - startedAt).toBeLessThan(10_000);
  }, 20_000);

  it("rejects a pasted callback whose state belongs to another attempt", async () => {
    const { setNonce } = fakeAuthServer({});
    const holder = pasteCallbacks(() => "code=abc&state=not-mine&client_id=x", setNonce);
    await expect(loginChatGPT(holder.callbacks, files)).rejects.toThrow(/state mismatch/i);
  }, 20_000);

  it("re-asks when the paste isn't a callback URL", async () => {
    const { setNonce } = fakeAuthServer({});
    let attempt = 0;
    let opened: URL | undefined;
    const prompts: string[] = [];
    const callbacks: OAuthLoginCallbacks = {
      onOpenUrl: (url) => {
        opened = new URL(url);
        setNonce(opened.searchParams.get("nonce")!);
      },
      onStatus: () => {},
      onPromptCode: async (message) => {
        prompts.push(message);
        attempt++;
        if (attempt === 1) return "oops wrong clipboard";
        return `${opened!.searchParams.get("redirect_uri")}?${firstRegistration(opened!)}`;
      },
    };
    const creds = await loginChatGPT(callbacks, files);
    expect(attempt).toBe(2);
    expect(prompts[1]).toContain("wasn't a callback URL");
    expect(creds.accountId).toBe("user-sub-1");
  }, 20_000);
});

describe("ChatGPT plan tokens", () => {
  it("refreshes with the issued client ID and the resource", async () => {
    const { server } = fakeAuthServer({});
    const creds = await refreshChatGPTToken({ refreshToken: "r1", clientId: "oaiapp_issued" });
    const form = server.posts.get("/api/accounts/oauth/token")![0]!;
    expect(form.get("grant_type")).toBe("refresh_token");
    expect(form.get("client_id")).toBe("oaiapp_issued");
    expect(form.get("resource")).toBe("https://api.openai.com/v1");
    expect(form.get("scope")).toBeNull();
    expect(creds.accessToken).toBe("plan-access");
    expect(creds.refreshToken).toBe("plan-refresh");
  });

  it("refuses to refresh without an issued client (an auth failure, so the sign-in is cleared)", async () => {
    await expect(refreshChatGPTToken({ refreshToken: "r1" })).rejects.toThrow(/\(401\)/);
  });

  it("revokes the refresh token on sign-out", async () => {
    const { server } = fakeAuthServer({});
    expect(await revokeChatGPTSignIn({ refreshToken: "r1", clientId: "oaiapp_issued" })).toBe(true);
    const form = server.posts.get("/api/accounts/oauth/revoke")![0]!;
    expect(form.get("token")).toBe("r1");
    expect(form.get("token_type_hint")).toBe("refresh_token");
    expect(form.get("client_id")).toBe("oaiapp_issued");
  });

  it("reports an unconfirmed revoke after retrying a server error", async () => {
    const fetchMock = vi.fn(async () => new Response("", { status: 503 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    expect(await revokeChatGPTSignIn({ refreshToken: "r", clientId: "c" }, { backoffMs: 1 })).toBe(
      false,
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("keeps one host ID per machine, owner-only", async () => {
    const first = await getChatGPTHostId(files.hostIdFile);
    expect(first).toMatch(/^urn:uuid:[0-9a-f-]{36}$/);
    expect(await getChatGPTHostId(files.hostIdFile)).toBe(first);
    if (process.platform !== "win32") {
      expect((await fs.stat(files.hostIdFile)).mode & 0o777).toBe(0o600);
    }
  });
});
