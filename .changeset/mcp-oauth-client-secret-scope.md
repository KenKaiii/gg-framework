---
"@kenkaiiii/gg-engine": minor
---

MCP: a pre-registered OAuth client can now carry a client secret (sent with `client_secret_post`, never written to disk) and a `scope` that replaces the server's advertised scopes at sign-in. This is what Gmail's MCP server (`gmailmcp.googleapis.com`) needs.
