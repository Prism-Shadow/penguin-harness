# PRFC-0047 On-Demand MCP Discovery and Execution

[中文版](PRFC-0047-on-demand-mcp.zh.md)

- Feature Name: `on-demand-mcp`
- Start Date: 2026-12-02
- Category: Harness / Agent
- Related: [PRFC-0009](./PRFC-0009-sandbox.md) "Agent Sandbox", [PRFC-0018](./PRFC-0018-amsp.md) "AMSP and Agent API", [PRFC-0044](https://github.com/Prism-Shadow/penguin-harness/pull/2152) "Session tool orchestration with CodeMode" (proposed), [PRFC-0048](https://github.com/Prism-Shadow/penguin-harness/pull/2049) "MCP OAuth Sign-In" (proposed)

## Summary

An MCP server can be marked `exposure: on-demand`. Its tool schemas then stay out of the request, and opening a model context no longer waits for it. The model reaches such servers through two fixed tools: `mcp_search` finds tools and returns their input schemas, and `mcp_call` runs one through the same approval, Trace and output path as any other tool. An entry without `exposure` is `direct` and behaves as it does today.

## Motivation

Today every tool of every configured MCP server is sent to the model as `mcp__<server>__<tool>`, and all servers connect before a context's first request. That costs three things:

- **Context.** The GitHub server in pi's evaluation catalog has 91 tools, roughly 26,000 tokens in every request, including those that never touch GitHub.
- **Waiting.** One slow server delays the first answer, by up to its connect timeout.
- **Rigidity.** Providers cache a request by its prefix, and `tools` is at the front. Changing a tool in the middle of a conversation makes the provider read all of it again at full price.

## Guide-level explanation

| | `direct` (also when omitted) | `on-demand` |
| --- | --- | --- |
| What the model sees at the start | Every tool with its schema | One line in the description of `mcp_search` |
| When it connects | Before the context's first request | On first use |
| How a tool is called | `mcp__<server>__<tool>` | `mcp_call` |

`direct` suits a small server that is used in most turns, `on-demand` a large one or one used now and then.

The model asks `mcp_search` for "list open pull requests" and gets the matching tools with their schemas, so the next step is the call. A person sees the same approval card as for a direct tool, with the server and the tool behind the call.

## Reference-level explanation

### Configuration

`exposure` is `direct` or `on-demand`. `description` is one line of literal text by the operator. `disabledTools` names tools the Agent can neither find nor call, for direct servers too. Loading a configuration never writes a field back.

### The server list in `mcp_search`

The description of `mcp_search` carries one line per on-demand server: its name and the operator's `description`, within a fixed room that the servers share. The list holds only what the configuration says and is fixed for the life of a context. It is not in the system prompt, because a Session reopened from its Trace keeps the recorded prompt but takes its tools from the current configuration.

A server's own `instructions` never enter the list. They are text from outside, and would be read in every request before anybody used the server.

### Search

Search ranks the tools by the words of their names, descriptions and parameters. The best matches come with their input schemas while the answer has room, a long schema shortened; the rest are only named. With a `server` and no `query` it lists that server's tools.

A search goes by the servers' live lists and connects those it needs. It waits a bounded time for each; a server that doesn't answer is named in the result, and the others still answer.

### A call

1. **Hooks** judge the call before anything connects. They receive it as if it had been direct, `mcp__<server>__<tool>` with the tool's own arguments, so a hook that matches a tool's name holds when its server moves to on-demand.
2. **Approval** is asked for the target. Its permission is the entry's `permission`, or else what the connected server says of the tool (`readOnlyHint`), with `rw` when neither says otherwise. A call judged read-only is refused if the server has made the tool a writing one by the time it is sent.
3. **Run.** An unknown or disabled tool is refused. The arguments go to the server as they are, as for a direct server: a check in the host would run the server's own `pattern` expressions, and one of them can hold up the host for minutes. Timeout, cancellation, Trace, images and the output limit are those of any tool.

`mcp_search` itself is read-only. A call by an on-demand tool's direct name is answered with the `mcp_call` to make instead.

### Lost connections

A dropped server is connected again when it is next used. A call that was sent is not repeated, except once after the server said that it did not run it: a `401` answered with a new token, or an expired session.

### Compatibility

An entry without `exposure` keeps its tool names, its connection timing and its place in `tools`. Older versions ignore the new fields: they read an on-demand entry as direct and offer disabled tools again. Reinstalling a plugin's server keeps the installed entry's `exposure`, its disabled tools, and its `permission` where that is stricter. AMSP gains no record type. Credentials are attached in the host ([PRFC-0048](https://github.com/Prism-Shadow/penguin-harness/pull/2049)); neither tool carries one.

## Invariants

### On-demand servers leave the request prefix alone

> While a Session runs in an open context, no on-demand server that connects, reconnects or changes its tools alters [the tools sent to the model](#the-server-list-in-mcp_search).

The saving exists only while the provider's prompt cache holds. A single changed byte in `tools` makes the whole conversation uncached.

### Opening a context never waits for an on-demand server

> A context opens without connecting to, listing or waiting for any on-demand server.

Otherwise every installed server costs time and memory again, even when its schemas are hidden.

### A call is judged by its target

> [Disabled tools, hooks and approval](#a-call) apply to the server and tool an `mcp_call` names, as configured in the Session that makes the call, exactly as if the tool had been called directly.

If the gateway were judged by its own name, one approval would cover every tool of every server.

### An uncertain call is never repeated

> A tool call whose outcome is unknown is reported as failed and [never sent again](#lost-connections) by the host.

The server may have acted before the connection broke. A repeat could send the message twice.

### Omitted exposure means direct

> An entry without [`exposure`](#configuration) is direct in every version and every file.

An upgrade must not take tools away from an Agent, and an entry must be readable on its own.

## Drawbacks

- **One more step**, and the first search of a Session waits for its servers.
- **Weaker argument checking.** The provider sees `arguments` as a free object, so a mistake reaches the server, whose error tells the model.
- **Unproven with weak models.** Published gains are for search built into the provider.
- **A search or an unanswered approval can start a server**, since only the live list says what a tool does. Direct servers start without asking today.

## Rationale and alternatives

A fixed pair of tools works with every model provider, keeps the prefix stable, and turns each MCP call into a tool call that the harness already knows how to approve, show, cancel and record.

| Alternative | Why not |
| --- | --- |
| **A CLI for the model** in the shell | `exec_command` is a write tool, so every search would ask a person. The shell holds the server's API token, which can answer the approval of the call it guards. Without network in the sandbox it can't reach the host. Images are lost |
| **Native deferral by the provider**, or Codex's `tool_search` on top of it | Only some models of some providers have it. Emulated elsewhere, each search would change `tools` and lose the cache |
| **pi's `codemode`**, where scripts call the tools | It needs a script sandbox; ours is only proposed ([PRFC-0044](https://github.com/Prism-Shadow/penguin-harness/pull/2152)) |
| **Omitted `exposure` means on-demand** | An upgrade would silently remove tools that prompts, Skills and hooks name |

## Prior art

[pi](https://github.com/earendil-works/pi) sets the exposure per server and ranks over parameter names. [Codex](https://github.com/openai/codex) returns full schemas from its search and checks disabled tools again at the call. We take over all of these. [Claude Code](https://code.claude.com/docs/en/mcp) defers through Anthropic's tool search. The [MCP client best practices](https://modelcontextprotocol.io/docs/2026-07-28/develop/clients/client-best-practices) name a single stable call tool as a way to keep the prompt cache.

## Unresolved questions

1. **What new servers get.** A new entry is `direct` until both modes have been compared with a weak model. The meaning of an omitted field doesn't change either way.
2. **Network policy for remote servers.** A Session's [sandbox](./PRFC-0009-sandbox.md#what-gets-confined) doesn't apply to `http` and `sse` connections, which the host makes. That holds for direct servers too.

---

## Changes

### v1.0.0

- Initial version: `exposure` per server with `direct` when omitted, the tools `mcp_search` and `mcp_call`, a server list fixed per context, disabled tools, and five invariants.
