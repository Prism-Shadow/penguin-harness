# PRFC-0047 On-Demand MCP Discovery and Execution

[中文版](PRFC-0047-on-demand-mcp.zh.md)

- Feature Name: `on-demand-mcp`
- Start Date: 2026-12-02
- Category: Harness / Agent
- Related: [PRFC-0009](./PRFC-0009-sandbox.md) "Agent Sandbox", [PRFC-0018](./PRFC-0018-amsp.md) "AMSP and Agent API", [PRFC-0044](https://github.com/Prism-Shadow/penguin-harness/pull/2152) "Session tool orchestration with CodeMode" (proposed), [PRFC-0048](https://github.com/Prism-Shadow/penguin-harness/pull/2049) "MCP OAuth Sign-In" (proposed)

## Summary
[summary]: #summary

An MCP server can be marked `exposure: on-demand`. Its tool schemas then stay out of the request, and opening a model context no longer waits for it. The model reaches such servers through two fixed tools: `mcp_search` finds tools and returns their input schemas, and `mcp_call` runs one through the same approval, Trace and output path as any other tool. An entry without `exposure` is `direct` and behaves as it does today.

## Motivation
[motivation]: #motivation

Today every tool of every configured MCP server is sent to the model as `mcp__<server>__<tool>`, and all servers connect before a context's first request. That has three costs:

- **Context.** The GitHub server in pi's evaluation catalog has 91 tools. Their names, descriptions and input schemas are about 104,000 characters, roughly 26,000 tokens, in every request, including those that never touch GitHub.
- **Waiting.** One slow server delays the first answer, by up to its connect timeout (10 seconds by default).
- **Rigidity.** Providers cache a request by its prefix, and `tools` is at the front. Adding or refreshing a tool in the middle of a conversation makes the provider read the whole conversation again at full price.

Doing nothing leaves users to choose between installing few servers and paying for all of them in every request.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Choosing how a server is exposed

```yaml
tools:
  mcpServers:
    - name: github
      config:
        url: https://api.githubcopilot.com/mcp/
        headers:
          Authorization: Bearer ${GITHUB_MCP_TOKEN}
        exposure: on-demand
        description: Issues, pull requests and repository contents
        disabledTools: [delete_file]
    - name: local-sqlite
      config:
        command: mcp-server-sqlite
        args: ["--db-path", "./app.db"]
```

`github` is on demand. `local-sqlite` has no `exposure`, so it is direct.

| | `direct` (also when omitted) | `on-demand` |
| --- | --- | --- |
| What the model sees at the start | Every tool with its schema | One line in the description of `mcp_search` |
| When it connects | Before the context's first request | On first use |
| How a tool is called | `mcp__<server>__<tool>` | `mcp_call` |
| If its tool list changes | The model gets the new list at the next context; a reconnect within one changes nothing | Visible in the next search while the server is connected; otherwise see [the catalog](#search-and-the-catalog) |

`direct` suits a small server that is used in most turns. `on-demand` suits large servers and those used now and then.

### What the model does

An Agent with at least one on-demand server has two more tools. An Agent without one does not have them.

```text
mcp_search { "query": "list open pull requests" }
  → github  list_pull_requests  "List pull requests in a repository"  { owner, repo, state?, … }
    … up to 8 matches, each with its input schema while the answer has room

mcp_call { "server": "github", "tool": "list_pull_requests",
           "arguments": { "owner": "Prism-Shadow", "repo": "penguin-harness", "state": "open" } }
```

A search returns schemas, so the next step is the call. `mcp_search` with a `server` and no `query` lists that server's tools; for a large server the list has only names and first words, and a search shows the schemas. `mcp_call` also accepts the full name `mcp__github__list_pull_requests`, so a Skill that names tools that way still works.

A person sees the same approval card as for a direct tool. It names the server and the tool behind the call.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Configuration

- `exposure` is `direct` or `on-demand`. Omitted means `direct`, and loading a configuration never writes the field back.
- `description` is one line written by the operator. It is literal text: a `${KEY}` in it is not a vault reference.
- `enabledTools` and `disabledTools` narrow a server to some of its tools. The filter applies to discovery and again to every call. A tool named in both is disabled.
- Changing `exposure`, `description`, `permission` or a filter does not restart the server. Only a change to how it is reached does.

### The server list in `mcp_search`

The description of `mcp_search` carries one line per on-demand server: its name and the operator's `description`. A server without a description shows its name alone. A line has at most 250 characters and the list 4,096. When the list is too long, all descriptions shrink evenly, and names are dropped last.

The list is fixed for the life of a context. It sits in the tool's description and not in the system prompt because a Session reopened from its Trace keeps the recorded prompt but takes its tools from the current configuration; a list in the prompt could then name servers that are gone. Because the list holds only what the configuration says, reopening a Session gives the same list as long as the configuration is the same.

A server's own `instructions` never enter the list. They are text from outside, and there they would be read in every request before anybody used the server.

### Search and the catalog

Search ranks tools with BM25 over server name, tool name, title, description, and parameter names and descriptions; names weigh more. It returns 8 matches by default. A large input schema is compacted before it is shown. An answer stops at 15,000 characters: the best matches come with their schemas, and those that no longer fit are only named. A server listed without a query is shown with all schemas if they fit into 6,000 characters, and otherwise by the names and first words of its tools.

The host keeps a catalog of each server's tools and answers searches from it, so a known server need not be started to be searched. The first search of an unknown server connects to it. A server that cannot connect is named in the result, and the others still answer.

A catalog belongs to one transport configuration and one credential, identified by a hash. Vault values and tokens are replaced in its descriptions. A vault value that a server itself puts into an `enum`, a `const` or a name stays, since a call could not match it otherwise. With [PRFC-0048](https://github.com/Prism-Shadow/penguin-harness/pull/2049), a tool that carries a sign-in token in such a place is left out, for direct servers too. The catalog is dropped when the configuration changes or the account is signed out, and refreshed when the server connects or announces a changed list.

A catalog is good for 30 minutes from when it was read, and an empty list is never kept: a server may only not have been ready. While no Session is connected, nobody hears that a server changed its tools, so an answer that would rest on memory alone is checked. A listing of one server, and a search that matches nothing, connect the remembered servers they concern and look again, at most once per server and context. When such a server can't be reached, the answer shows what is remembered and says so. A connection test of a saved entry drops its catalog. Catalogs are kept in the host's memory only, within a fixed total size, so a restart costs one connection per server.

### A call

1. **Hooks.** Pre-tool hooks judge the target from the call alone, before anything connects. A hook that allows or denies the call settles it.
2. **Approval.** Otherwise the host connects if necessary, looks the tool up in the server's live list, never only in the catalog, and asks for approval of the target. The permission is the entry's `permission`, or else the live `readOnlyHint` annotation, with `rw` when neither says otherwise. The card shows server and tool.
3. **Check.** After the approval and before anything is sent, an unknown tool is answered with the nearest names, and arguments that don't fit the tool's schema are refused. A schema that the validator can't compile says nothing about the arguments, so they go to the server as they are.
4. **Run.** Timeout, cancellation, Trace, image results and the output limit are those of an ordinary tool. Output over the limit is cut and the full text saved to a file that the model can read.

Judging a call connects its server: the catalog doesn't say what a tool may do, and only the live list carries the annotation. So a server may start before the person has answered, though its tool doesn't run. If the server can't be reached or doesn't list the tool, the permission is `rw`. A call judged `r` is held to that answer: if the server lists its tool as a writing one by the time the call is sent, also over a connection opened in between, the call is refused before it reaches the server, and the model may make it again to have it judged anew.

Hooks receive the call as if it had been direct: the name is `mcp__<server>__<tool>` and the arguments are the tool's own, however the model wrote the call. A hook that matches the name of a tool therefore holds when its server moves to on-demand; one that matches `mcp_call` sees only calls that name no target. The Trace keeps `mcp_call` as the model made it.

`mcp_search` has the permission `r`: read-only mode does not ask for it. A direct-name call to an on-demand tool fails with the `mcp_call` to use instead.

### Lost connections

A dropped server is reconnected when it is next used, a direct one also at the next context. Reading its tool list (`tools/list`) may be repeated once. A tool call that was sent is not repeated, except once after a definite refusal, when the server says it did not run it: a `401` answered with a new token, or an expired session. If a server asks for input in the middle of a call, which this version does not support, the call fails and says so.

### Groundwork in the MCP provider

Some of the above needs fixes that also help direct servers and ship before this design: one connection attempt per server and recovery of dead ones, an approval context that carries the target's permission, redaction of vault values from all results, and support for servers that speak only MCP 2026-07-28. They are prerequisites and are not specified here.

### Compatibility

- **Existing Agents.** An entry without `exposure` keeps its tool names, its connection timing and its place in `tools`. Nothing is migrated.
- **Older versions.** They ignore the new fields and read an on-demand entry as direct. They ignore `enabledTools` and `disabledTools` too, so a tool that was turned off is offered to the model again.
- **Plugins.** Reinstalling a plugin's server keeps the installed entry's `exposure` and `enabledTools`, and its `permission` where that is stricter. The tools disabled by the installed entry and by the plugin are all disabled. The installed `description` stays if the plugin ships none.
- **AMSP.** `mcp_search` and `mcp_call` are ordinary tool calls. There is no new record type, and `mcp_connect_begin` and `mcp_connect_end` still describe direct servers only.
- **OAuth.** Credentials are attached in the host when it connects ([PRFC-0048](https://github.com/Prism-Shadow/penguin-harness/pull/2049)); neither tool ever carries one.

### What tests must show

- With an on-demand server that never answers, the first request leaves without delay and no connection was tried.
- `tools` is byte-identical before and after an on-demand server connects, reconnects and changes its tool list.
- A configuration without `exposure` produces the same `tools` as before and is not rewritten.
- Read-only mode allows a search and a read tool, and asks for a write tool and for an unknown one. A subagent whose server has the same name as its parent's is judged by its own entry.
- A server killed during a call receives that call once. The next call reconnects.
- A disabled tool can be neither found nor called. Arguments that break a schema the validator can read never reach the server. An image result arrives as an image.

## Invariants
[invariants]: #invariants

### On-demand servers leave the request prefix alone

> While a Session runs in an open context, no on-demand server that connects, reconnects or changes its tools alters [the tools sent to the model](#the-server-list-in-mcp_search).

The saving exists only while the provider's prompt cache holds. A single changed byte in `tools` makes the whole conversation uncached.

### Opening a context never waits for an on-demand server

> A context opens without connecting to, listing or waiting for any [on-demand server](#choosing-how-a-server-is-exposed).

Otherwise every installed server costs time and memory again, even when its schemas are hidden.

### A call is judged by its target

> [Filters, hooks and approval](#a-call) apply to the server and tool an `mcp_call` names, as configured in the Session that makes the call, exactly as if the tool had been called directly.

If the gateway were judged by its own name, one approval would cover every tool of every server.

### An uncertain call is never repeated

> A tool call whose outcome is unknown is reported as failed and [never sent again](#lost-connections) by the host.

The server may have acted before the connection broke. A repeat could create the issue or send the message twice.

### Omitted exposure means direct

> An entry without [`exposure`](#configuration) is direct in every version and every file, and only a value written in the entry makes it on-demand.

An upgrade must not take tools away from an Agent, and an entry must be readable on its own.

## Drawbacks
[drawbacks]: #drawbacks

- **One more step.** The model must search before the first call. For a small server that is used in most turns, `direct` is cheaper.
- **Weaker argument checking by the provider.** The provider sees `arguments` as a free object, so it can't enforce the tool's schema. The host checks it instead, and a mistake costs a turn, or reaches the server if the schema can't be compiled.
- **Unproven with weak models.** Published gains are for search built into the provider. How well small models use a gateway has to be measured.
- **Results reach the model unfiltered.** Unlike in a shell pipeline or a script, the model can't reduce a result before it sees it. The output limit and the saved file soften this.
- **A search or an unanswered approval can start a server.** In read-only mode `mcp_search` needs no approval, although the first search of a `stdio` server starts its process; always-ask mode asks for every tool, this one included. An `mcp_call` starts the server to learn the permission of its target, even if the person then refuses. Direct servers start without asking today.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

A fixed pair of tools works with every model provider, keeps the prefix stable, and turns each MCP call into a tool call that the harness already knows how to approve, show, cancel and record.

| Alternative | Why not |
| --- | --- |
| **A CLI for the model** (`penguin mcp call …` in the shell), the earlier version of this RFC | `exec_command` is a write tool, so in read-only mode every search would ask a person, and in an unattended Session it would be denied. The shell holds the server's API token, and that token can answer the approval of the call it guards. Without network access in the sandbox the CLI can't reach the host. Images are lost. In return a shell can filter results with `jq`; a CLI can still be added for that later |
| **Native deferral by the provider** (`defer_loading` with a tool search) | Anthropic and OpenAI offer it for some of their models only, and our model layer (`@prismshadow/mmsp` 0.6.1) doesn't support it. A user's other models would need a second mechanism anyway |
| **Codex's `tool_search`**, which then declares the found tools | It relies on the same native support; for a model without it Codex sends all tools directly. Emulated elsewhere, each search would change `tools` and lose the cache |
| **pi's `codemode`**, where scripts call the tools | Strong for filtering and combining results, but it needs a script sandbox. Ours is only proposed ([PRFC-0044](https://github.com/Prism-Shadow/penguin-harness/pull/2152)), is off by default, and leaves MCP tools out of its first version. If it admits them, it uses the same catalog and approval path |
| **Omitted `exposure` means on-demand** | An upgrade would silently remove tools that prompts, Skills and hooks name |
| **Doing nothing** | The costs under Motivation stay and grow with each server installed |

## Prior art
[prior-art]: #prior-art

As of December 2026:

- **[pi](https://github.com/earendil-works/pi)** had refused MCP and took it into its core on 2026-09-29 ([announcement](https://earendil.com/posts/you-said-no-mcp/)). Each server or tool is `codemode` (the default), `deferred`, `direct` or `hidden`. Its shell commands manage servers; the model doesn't call tools through them. From pi we take the exposure per server, the even shrinking of descriptions and the ranking over parameter names.
- **[Codex](https://github.com/openai/codex)** defers MCP tools whenever the model supports `tool_search`, with no size threshold, and sends them directly otherwise. Its search returns full schemas, so the call can follow at once. We do the same, and also take its tool filters that are checked again at call time.
- **[Claude Code](https://code.claude.com/docs/en/mcp)** defers MCP tools by default through Anthropic's tool search. At the start it shows tool names and server instructions. It also has an optional threshold mode and an `alwaysLoad` exception.
- **[MCP client best practices](https://modelcontextprotocol.io/docs/2026-07-28/develop/clients/client-best-practices)** name a single stable call tool as one of the ways to keep the prompt cache. They also suggest a size threshold; we show the measured size and leave the choice to the operator.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

1. **What new servers get.** Until it is measured, a new entry is `direct`; the dialog offers the choice and shows the measured size of the server's schemas. A comparison of both modes with a weak model, on one lookup and one longer task, decides whether the product should write `on-demand` for new entries. The meaning of an omitted field doesn't change either way.
2. **Network policy for remote servers.** A Session's [sandbox](./PRFC-0009-sandbox.md#what-gets-confined) confines `stdio` servers, but its network tier does not apply to `http` and `sse` connections, which the host makes. That holds for direct servers too and needs a decision of its own.

## Future possibilities
[future-possibilities]: #future-possibilities

- MCP resources through the same two-step pattern, and MCP prompts as commands in the message box.
- Stopping an idle `stdio` server and starting it again on the next call.
- Native deferral behind the same `exposure` setting, once the model layer supports it.

---

## Changes

### v1.0.0

- Initial version: `exposure` per server with `direct` when omitted, the tools `mcp_search` and `mcp_call`, a server list fixed per context, a catalog on the host, tool filters, and five invariants.
