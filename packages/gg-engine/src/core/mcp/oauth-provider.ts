import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/client";
import type {
  OAuthClientProvider,
  OAuthClientInformation,
  OAuthClientInformationFull,
  OAuthClientMetadata,
  OAuthTokens,
} from "@modelcontextprotocol/client";
import crypto from "node:crypto";
import { McpOAuthStore } from "./oauth-store.js";

/**
 * Fixed loopback port for remote-MCP OAuth callbacks. It must stay STABLE across
 * logins: the redirect URI is baked into the dynamic client registration (RFC
 * 7591), so a changing port would invalidate the saved registration and force a
 * fresh one every time. Distinct from the provider-login port (1455).
 */
export const MCP_OAUTH_CALLBACK_PORT = 41999;
export const MCP_OAUTH_CALLBACK_PATH = "/oauth/callback";

/** The exact redirect URI registered with the authorization server. */
export function mcpOAuthRedirectUrl(port = MCP_OAUTH_CALLBACK_PORT): string {
  return `http://localhost:${port}${MCP_OAUTH_CALLBACK_PATH}`;
}

/**
 * `OAuthClientProvider` for a single remote MCP server, backed by the on-disk
 * `McpOAuthStore`. The MCP SDK drives the whole RFC 6749/7591/8414 flow through
 * this object:
 *
 * - At connect time it reads `tokens()`; if absent/expired it tries a refresh,
 *   and if that fails it calls `redirectToAuthorization()` then throws
 *   `UnauthorizedError`.
 * - `redirectToAuthorization` is a NO-OP unless an `onRedirect` callback is
 *   supplied. Non-interactive paths (startup connect, add-probe) leave it unset,
 *   so a server needing auth fails cleanly (→ "requires login") without
 *   surprising the user with a browser tab. The interactive login path supplies
 *   `onRedirect` to open the browser.
 */
export class McpOAuthProvider implements OAuthClientProvider {
  private readonly store: McpOAuthStore;
  private readonly serverName: string;
  private readonly onRedirect?: (url: URL) => void;
  private readonly scope?: string;
  private readonly clientId?: string;
  private readonly clientSecret?: string;
  private readonly callbackPort?: number;

  constructor(opts: {
    serverName: string;
    store?: McpOAuthStore;
    /** When set, the server is allowed to drive an interactive browser login. */
    onRedirect?: (url: URL) => void;
    scope?: string;
    /** A pre-registered client (`--client-id`): skips dynamic registration. */
    clientId?: string;
    /**
     * The pre-registered client's secret. Sent in the token request body
     * (`client_secret_post`) and never written to the OAuth store: the host
     * keeps it (e.g. in the OS keyring) and passes it in on every connect.
     * Ignored without `clientId`.
     */
    clientSecret?: string;
    /** Redirect port the pre-registered client expects (`--callback-port`). */
    callbackPort?: number;
  }) {
    this.clientId = opts.clientId;
    this.clientSecret = opts.clientId ? opts.clientSecret || undefined : undefined;
    this.callbackPort = opts.callbackPort;
    this.serverName = opts.serverName;
    this.store = opts.store ?? new McpOAuthStore();
    this.onRedirect = opts.onRedirect;
    this.scope = opts.scope;
  }

  get redirectUrl(): string {
    return mcpOAuthRedirectUrl(this.callbackPort);
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: "GG Coder",
      client_uri: "https://github.com/kenkaiii/gg-coder",
      redirect_uris: [this.redirectUrl],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: this.clientSecret ? "client_secret_post" : "none",
      ...(this.scope ? { scope: this.scope } : {}),
    };
  }

  async state(): Promise<string> {
    const entry = await this.store.get(this.serverName);
    if (entry.state) return entry.state;
    const fresh = crypto.randomBytes(16).toString("hex");
    await this.store.patch(this.serverName, { state: fresh });
    return fresh;
  }

  async clientInformation(): Promise<OAuthClientInformationFull | undefined> {
    const entry = await this.store.get(this.serverName);
    if (!this.clientId) return entry.clientInformation;
    const saved =
      entry.clientInformation?.client_id === this.clientId ? entry.clientInformation : undefined;
    if (!this.clientSecret) {
      return saved ?? ({ client_id: this.clientId } as OAuthClientInformationFull);
    }
    // The secret is supplied by the host on every connect, so it wins over
    // anything saved, and pins the token request to client_secret_post.
    return {
      ...(saved ?? {}),
      client_id: this.clientId,
      client_secret: this.clientSecret,
      token_endpoint_auth_method: "client_secret_post",
    } as OAuthClientInformationFull;
  }

  async saveClientInformation(info: OAuthClientInformation): Promise<void> {
    let toSave = info as OAuthClientInformationFull;
    if (this.clientSecret && toSave.client_secret === this.clientSecret) {
      // The SDK saves back what clientInformation() returned (stamped with the
      // issuer). A host-supplied secret stays with the host, not in the file.
      const { client_secret: _secret, token_endpoint_auth_method: _method, ...rest } = toSave;
      toSave = rest as OAuthClientInformationFull;
    }
    await this.store.patch(this.serverName, { clientInformation: toSave });
  }

  async tokens(): Promise<OAuthTokens | undefined> {
    const entry = await this.store.get(this.serverName);
    return entry.tokens;
  }

  async saveTokens(tokens: OAuthTokens): Promise<void> {
    await this.store.patch(this.serverName, { tokens });
  }

  redirectToAuthorization(authorizationUrl: URL): void {
    // A configured scope is what the pre-registered client was set up for, so it
    // replaces whatever the SDK picked (it prefers the server's own
    // `scopes_supported`, which can ask for far more than the client needs).
    if (this.scope) authorizationUrl.searchParams.set("scope", this.scope);
    // Only interactive logins open a browser; otherwise this is intentionally a
    // no-op so the SDK throws UnauthorizedError and the caller marks the server
    // as "requires login" instead of popping a tab during a background connect.
    this.onRedirect?.(authorizationUrl);
  }

  async saveCodeVerifier(codeVerifier: string): Promise<void> {
    await this.store.patch(this.serverName, { codeVerifier });
  }

  async codeVerifier(): Promise<string> {
    const entry = await this.store.get(this.serverName);
    if (!entry.codeVerifier) {
      // v2 consolidates every OAuth failure onto OAuthError + OAuthErrorCode, so
      // callers can classify this with the same check they use for a rejected
      // token exchange instead of matching on a bare Error message.
      throw new OAuthError(
        OAuthErrorCode.InvalidGrant,
        `No PKCE code verifier saved for MCP server "${this.serverName}". Start the login again.`,
      );
    }
    return entry.codeVerifier;
  }
}
