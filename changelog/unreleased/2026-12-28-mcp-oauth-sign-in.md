# Sign in to MCP servers with OAuth

- **Date:** 2026-12-28
- **Type:** feature
- **Scope:** `library/mcp`, `library/agent`, `library/db`, `packages/core`, `packages/server`, `packages/web`
- **PR:** [#2572](https://github.com/Prism-Shadow/penguin-harness/pull/2572)

[中文版](2026-12-28-mcp-oauth-sign-in.zh.md)

An agent can sign in to `http` and `sse` MCP servers that require OAuth. The Project owner selects **Sign in** on the server's row on the agent's **Tools** tab, or runs `penguin agent mcp login <server>`. Before, such servers were skipped.

## Details

- The sign-in belongs to the agent: everyone who uses it acts on the server with that account. The dialog names the host that asks for the approval before it opens the page.
- Where the browser can't come back to PenguinHarness, the owner pastes the address it ended on.
- Access is renewed on its own. The row asks for a new sign-in, or for more access, when it is needed.
- An on-demand server uses the new sign-in from its next call. After a sign-out, the tools of the old account are no longer found.
- An entry with `oauth.client_secret` also needs `oauth.issuer`; the secret goes to that sign-in service only. One in a private network has to be named there, too.
- A server at an `http://` address can be signed in to only when it is an IP address in the private network or this machine. Its sign-in service needs `https`, unless both are on this machine.
- `penguin agent mcp ls` and `logout` list the sign-ins and end one. Changing a server's URL or `oauth.issuer`, or removing the server, ends it as well.
- Tokens are kept in the server's database, `web.db`, and not in exports, API answers, Traces or tool results. The file is now readable by the server's own account only (mode 0600), and `read_file` refuses it. An agent's shell can still read it, also under the sandbox presets. To prevent that, choose the network **None** and enter the data root under **Masked paths**.
