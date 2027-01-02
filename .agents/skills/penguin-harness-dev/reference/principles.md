# Principles

Use them when several ways are open and nobody has said which. Find the ones your options touch, take the option that breaks none, and name the principle you decided by in the PR. A change counts when quality, cost or speed gets better and the other two do not get worse.

## Principles

The first four are the overall ones: they hold for every component.

### An Agent reads only what the job needs

Everything in a context is paid for on each request and pulls attention from the task. Keep one line in the context, the text in a file that is read on demand, and the beginning of a request unchanged, so that it stays cached.
When torn: a longer file read once, over a sentence every Agent carries.
Against it: a guide to one feature in the system prompt of every Agent.

### Least structure that works

Every option, gate, layer and mode has to be understood and kept working for years. Add one only if it guards a promise to the user or a boundary.
When torn: accept a small cost that is written down, over machinery that removes it. Of two features, ship the smaller complete one.
Against it: a loader, a second mode and a setting, to save one download.

### Nothing fails or disappears silently

People and Agents act on what they are told. An unknown input is handled or listed as ignored; an unsupported case is named where it is met.
When torn: a plain refusal that says what to do, over a quiet guess.
Against it: a chat channel that receives nothing and never says so.

### Better means measured

A result is a behaviour somebody saw, or old against new on the same tasks: quality, cost and speed together. An opinion is not a result.
When torn: the cheapest evidence that settles the question, with a limit set before you start. What was not measured is called that.
Against it: a flagship model on every push, when a cheap one takes the same path.

### Files are the truth

People and Agents can read, edit and copy what shapes a run. Code assembles and shows it.
When torn: write the value into the file once, rather than fill it in at run time.
Against it: a missing model setting comes from a built-in list, so an upgrade changes a Project nobody edited.

### An Agent edits itself, never its limits

Prompts, Skills and memory are the Agent's to improve. Sandbox, keys and approvals are kept where it cannot loosen them.
When torn: a limit means what it says, for our own commands too, even when work stops.
Against it: a read-only mode that lets one trusted command write.

### The engine stays small and neutral

The engine runs the loop and knows no vendor, model or feature. What can be separated is a plugin.
When torn: fix the layer that owns the rule, even in another package, rather than guard against it here.
Against it: a special case for one provider in the engine.

### Record a fact once

Every reader of a stored format carries each field for ever. Derive what the records already say.
When torn: where each reader has to guess the fact, record it once at its source.
Against it: a new field for what the next record shows.

### Work and choices survive

Running work, unsent text and saved settings belong to the user. What they deleted stays deleted.
When torn: an update waits until work is idle.
Against it: a restart for a new version in the middle of a conversation.

### Break cleanly, migrate what people would miss

Code for an old format is a cost for years, and two live formats are worse.
When torn: where only convenience is lost, break and say how to recover. Where data would be lost or numbers change, migrate once and keep that code until the next major version. The owner decides each case.
Against it: an alias for a name nobody uses.

### Fix the cause, everywhere it occurs

Mended in one place, the fault waits for the next person in another.
When torn: a larger change that ends it everywhere, over a small one with a follow-up. A new ability can wait for its own change.
Against it: a display fault mended in the chat and left in the file preview.

### Quiet, consistent interface

One look from shared parts. Colour, motion and text change only when something did.
When torn: what the nearest page or a well-known tool does, over a new pattern. Remove before you add.
Against it: a tooltip that repeats the label.

## Components

The one rule that decides most when you change a component, what must never happen, and what checks both. `(nightly)` marks a browser spec that does not run on a pull request. "Not measured yet" is a gap, not a pass.

| id | principle | never | measured by |
| --- | --- | --- | --- |
| `chat` | One chat runs one task at a time | A message or an approval is lost or runs twice | `library/platform/test/session-manager.test.ts`, `packages/server/test/steer-if-busy.test.ts` |
| `a2ui` | A click fills the message box; the person presses Send | A broken block breaks the reply around it | `library/session/src/web/test/a2ui-reply.test.ts`, `packages/ui/test/a2ui.dom.test.ts` |
| `machines` | A chat stays on its machine and runs on while you are away | A machine's refusal signs the person out here | `packages/server/test/machines-session-forward.test.ts`, `packages/web/e2e/session-offline.spec.mjs` (nightly) |
| `project` | To anyone who is not a member, a Project does not exist | An answer or a log shows a key | `packages/server/test/authz.test.ts` |
| `agent` | An update replaces only the defaults nobody changed | An import replaces an Agent without a backup | `packages/core/test/kernel-version.test.ts`, `packages/server/test/agent-archive.test.ts` |
| `workspace` | A folder someone names must exist; none is made for it | A page from a Workspace runs with the person's sign-in | `library/workspace/test/workspace-guard.test.ts`, `packages/server/test/workspace-preview.test.ts` |
| `session` | The record is only added to, never rewritten | Prompt or tools change inside a running context | `packages/core/test/trace.test.ts`, `packages/core/test/prompt-cache-invariants.test.ts` |
| `model` | Requests follow the settings file, not the built-in list | A key goes to a server it was not entered for | `packages/core/test/model-connection.test.ts` |
| `plugins` | An install finishes whole or leaves nothing behind | Removing a plugin deletes people's data unasked | `library/plugin/test/install-rollback.test.ts`, `packages/server/test/plugin-uninstall.test.ts` |
| `app-center` | A version that will not load leaves the last one running | Showing the list of apps loads one of them | `packages/server/test/workbenches.test.ts`, `packages/server/test/app-center.test.ts` |
| `cost` | Tokens are stored; money is worked out when you look | A missing price is shown as free | `library/observability/test/usage.test.ts`; difference from the provider's bill: not measured yet |
| `resources` | Each item is checked again right before it is removed | A clean-up removes something still in use | `packages/server/test/storage/storage.test.ts` |
| `backup` | No backup holds a key; a restore keeps what is already here | A damaged file is restored in part | `packages/server/test/backup/backup.test.ts`, `plugins/backup/test/driver.test.ts` |
| `file-browser` | A save never overwrites what changed since you opened it | A path leads outside the Workspace | `packages/server/test/workspace-files.test.ts` |
| `terminal` | A person's shell is closed to Agents and to other people | A reload ends a running shell | `packages/server/test/terminal-stream.test.ts`, `packages/web/e2e/terminal.spec.mjs` |
| `mcp` | A server that fails is reported and never stops the chat | A vault value shows in an error or a Trace | `packages/core/test/mcp-tools.test.ts`, `packages/core/test/mcp-config.test.ts` |
| `skill` | The prompt holds one line per Skill; its text is read on use | An install leaves a mix of two versions | `packages/core/test/agent-skills.test.ts` |
| `sandbox` | With the sandbox on, what it cannot confine does not run | A member widens a sandbox past the server's settings | `library/sandbox/test/sandbox.test.ts`, `packages/server/test/session-sandbox-api.test.ts` |
| `memory` | Only the index enters a chat; a memory is read when needed | An import overwrites a memory without a yes | `packages/core/test/memory.test.ts`, `library/agent/test/memory.test.ts` |
| `vault` | A prompt names the keys and never carries a value | A value leaves in an export or an API answer | `packages/core/test/agent.test.ts`, `packages/server/test/vault.test.ts`, `packages/server/test/agent-archive.test.ts` |
| `agent-api` | Only a signed-in person opens an Agent or makes a key | A refusal tells that a closed Agent exists | `packages/server/test/agent-api-settings.test.ts`, `packages/server/test/amsp-routes.test.ts` |
| `trigger` | A run missed while the server was off is not made up | One time slot fires twice | `library/platform/test/scheduler.test.ts` |
| `browser` | The moment you take over, the Agent's input stops | One browser stands in for the other, which has other accounts | `plugins/browser-automation/test/server/takeover.test.ts`; success on real websites: not measured yet |
| `world` | A part that fails is reported; the rest still goes through | Messages that piled up while it was off start Tasks | `packages/server/test/messaging.test.ts`, `packages/server/test/messaging-telegram.test.ts` |
| `search` | Sources are what the search returned, or the list is empty | A chat model answers from memory as if it had searched | `plugins/multimodal-tools/test/accepts.test.ts`; quality of the answers: not measured yet |
| `multimodal` | What cannot work is refused before it costs money | An update repeats a paid request | `plugins/multimodal-tools/test/cli.test.ts`; quality of the results: not measured yet |
