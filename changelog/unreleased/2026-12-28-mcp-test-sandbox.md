# Test an MCP server under the sandbox

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `library/agent`, `packages/server`
- **PR:** [#2570](https://github.com/Prism-Shadow/penguin-harness/pull/2570), [#2572](https://github.com/Prism-Shadow/penguin-harness/pull/2572)

[中文版](2026-12-28-mcp-test-sandbox.zh.md)

A connection test in an agent's MCP settings now starts a local server under the current sandbox settings, as a new Session would. Before, the test ran it unconfined. If no sandbox backend can enforce the settings, the test reports that and doesn't start the server.
