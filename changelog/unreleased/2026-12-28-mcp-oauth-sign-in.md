# Sign in to MCP servers with OAuth

- **Date:** 2026-12-28
- **Type:** feature
- **Scope:** `library/mcp`, `library/agent`, `library/db`, `packages/core`, `packages/server`, `packages/web`
- **PR:** [#2572](https://github.com/Prism-Shadow/penguin-harness/pull/2572)

[中文版](2026-12-28-mcp-oauth-sign-in.zh.md)

An agent can sign in to `http` and `sse` MCP servers that require OAuth. The Project owner signs in where the server is saved, or with **Sign in** on its row on the agent's **Tools** tab. Before, such servers were skipped.

## Details

- Saving an MCP server now checks the connection. The dialog closes once the server answers with its tools; it offers the sign-in when the server wants one, and otherwise says why the server doesn't connect or which vault keys are missing. The entry is saved in every case.
- The sign-in belongs to the agent: everyone who uses it acts on the server with that account. The dialog names the host that asks for the approval before it opens the page. Once approved, the sign-in is complete, also when that dialog was closed meanwhile.
- Where the browser can't come back to PenguinHarness, the owner pastes the address it ended on. This also serves a server without a browser of its own.
- Access is renewed on its own. The row asks for a new sign-in, or for more access, when it is needed.
- An on-demand server uses the new sign-in from its next call. After a sign-out, the tools of the old account are no longer found.
- An entry with `oauth.client_secret` also needs `oauth.issuer`; the secret goes to that sign-in service only. One in a private network has to be named there, too.
- A server at an `http://` address can be signed in to only when it is an IP address in the private network or this machine. Its sign-in service needs `https`, unless both are on this machine.
- **Signed in** on the row shows the account and signs out. Changing a server's URL or `oauth.issuer`, or removing the server, ends it as well.
- Tokens are kept in the server's database, `web.db`, and not in exports, API answers, Traces or tool results. The file is now readable by the server's own account only (mode 0600). An agent's shell can still read it, also under the sandbox presets. To prevent that, choose the network **None** and enter the data root under **Masked paths**.
