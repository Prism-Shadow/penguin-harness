# PRFC-0016 Workspace Resources

[中文版](PRFC-0016-workspace-resources.zh.md)

- Feature Name: `workspace-resources`
- Start Date: 2026-12-18
- Category: Harness / Agent

## Summary
[summary]: #summary

This RFC defines **Workspace Resources**, declarative instructions (`AGENTS.md`, `AGENTS.override.md`) and Skills (`SKILL.md` directories) discovered from a trusted Workspace and an authorized bound execution user's home roots. They compose by reference with persistent Agent State on context open so trusted checkouts work on first use without one-time copying or import. Trust covers reading alone and excludes general workspace hooks.

## Motivation
[motivation]: #motivation

PenguinHarness separates Project config, persistent Agent State (`agent_state/`), and each Session's Workspace. Today Agents load only `agent_state/AGENTS.md` and `agent_state/skills/`. Because one Agent serves many checkouts, adopting repository `AGENTS.md` trees requires manually copying them into `agent_state/AGENTS.md`, while adopting `.agents/skills/` or `.claude/skills/` relies on pre-existing manual Skills import into `agent_state/skills/`. Those copies drift across worktrees, leak between checkouts, and ignore `~/.codex` and `~/.agents/skills/`.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

Project owns models, credentials, and command policy, while Agent State owns persistent `agent_state/AGENTS.md` and installed Skills. A Session's locked Workspace adds **Workspace Resources** by reference.

In trusted Git worktree `/work/app-wt/fix-auth` beside main `/work/app`, a Session locked to `packages/api` has an untracked local-only `packages/api/AGENTS.override.md` setting a local test port. Discovery stops at `/work/app-wt/fix-auth/.git`, skipping `/work/app`, and layers `agent_state/AGENTS.md`, `$CODEX_HOME/AGENTS.md`, worktree `AGENTS.md`, and `packages/api/AGENTS.override.md` over tracked `packages/api/AGENTS.md`. A `.claude` symlink to `.agents` deduplicates cleanly, and a migration Skill with `disable-model-invocation` set to `true` stays manual-only.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Roots, precedence, and isolation

Instructions assemble in ascending specificity. Persistent `agent_state/AGENTS.md` is always preserved first. When an execution user is validly bound and personal sources are permitted for the Session, `$CODEX_HOME` (defaulting to `~/.codex` when unset or empty) adds non-empty `AGENTS.override.md`, else `AGENTS.md`. In a trusted persistent Workspace (`cwd`), discovery walks inclusively from the trusted discovery root to `cwd`, selecting non-empty `AGENTS.override.md` over `AGENTS.md` per directory.

Project root is the nearest ancestor of `cwd` (inclusive) with a `.git` directory or file, anchoring a worktree without following gitdir to main, or `cwd` outside Git. Read trust is scoped to the execution identity, execution host, and canonical checkout root; discovery never scans ancestors beyond the trust grant, so the trusted discovery root is the deeper of the project root and the granted root.

Project Skills directories (`.agents/skills/` and `.claude/skills/`) are discovered at each directory from that trusted discovery root through `cwd` (inclusive). Skills resolve in deterministic precedence: nearest directory to `cwd` wins, with `.agents/skills/` (`project-agents`) winning ties over `.claude/skills/` (`project-claude`) in the same directory, followed by bound user `~/.agents/skills/` (`user-global`) and `agent_state/skills/` (`agent-state`). On name collisions, bare-name resolution follows this precedence while source-qualified selection retains access to shadowed installed Skills.

Canonical paths deduplicate links like `.claude` targeting `.agents`, keeping the higher-precedence origin, and are revalidated on every live read for both instruction files (including instruction symlinks) and Skills. Broken links and loops skip cleanly, while project symlinks whose canonical paths escape the trusted discovery root, as well as secret stores (`.vault.toml`, `.project_config.toml`), are refused.

Missing, unreadable, untrusted, and temporary Workspaces (`workspaces/tmp-<8hex>`) yield zero project resources. Only the Session origin in single-user local mode may authorize implicit execution-user binding; shared multi-user servers, unattended runs, and remote hosts lacking explicit OS-user binding disable personal user-global roots (`$CODEX_HOME`, `~/.codex`, `~/.agents/skills/`). Personal sources must not enter a shared Session visible to other users without an explicit sharing grant, and remote machines resolve only on their execution host.

### References, selection, bounds, and provenance

External Skills stay disk references without copying into Agent State, with relative files resolving against each Skill's directory.

With `skills.enabled` on, the prompt lists compact metadata (name, description, origin, path), omitting manual-only Skills with `disable-model-invocation` set to `true`.

Explicit selection (picker, slash command, or `[use_skills]`, including source-qualified selection for shadowed installed Skills) works even with `skills.enabled` off or `disable-model-invocation` set. Before dispatch, the harness verifies current trust and canonical path boundaries, reads live `SKILL.md`, checks the Skill body budget, and injects its full body and directory path. Name resolution must not silently retarget an explicit selection to another origin during dispatch after trust loss or deletion, and an explicit selection must not exceed its budget silently: missing, unreadable, invalid, untrusted, out-of-boundary, or oversized bodies are rejected before dispatch with a clear error naming the Skill and cause.

Injected instructions and prompt Skill metadata enforce deterministic size caps, truncating overflow with markers naming omitted or clipped sources, whereas explicit Skill bodies fail closed on overflow instead of truncating. Included entries record origin and canonical path provenance in context and `session_meta`.

### Lifecycle, Trace recovery, and trust

Session creation locks Workspace path, Agent, Project, execution host, and bound execution user. Each new model context (Session start, compaction rotation, model switch, or resume after closed compaction) resolves Workspace Resources fresh from disk—revalidating trust and canonical paths—into the new Trace's `session_meta`.

Resuming an open Trace replays `session_meta` verbatim without rewriting history, preserving prompt caching and fidelity. Changed or deleted instructions apply at the next context, omitting missing files. Trust loss blocks all new live reads—new contexts omit untrusted workspace resources, while explicit Skill dispatch and on-demand reads verify live trust and canonical paths and fail closed without retargeting—and never rewrites recorded Trace history.

Workspace trust covers declarative reading alone with no privilege escalation. Project command policy, approval mode, sandbox confinement, Vault isolation, and Agent State permissions stay unchanged, and Skill-referenced scripts still require ordinary tool approval and sandboxing.

## Invariants
[invariants]: #invariants

### Workspace resources remain references

> However Workspace Resources resolve, persistent Agent State instructions stay preserved and external resources never copy into Agent State.

References prevent branch drift and stop checkouts from polluting Agent State or snapshots.

### Untrusted and unauthorized sources stay empty

> Whenever a Workspace is missing, temporary, untrusted, or outside a granted trust boundary, project sources yield nothing; personal sources yield nothing without an authorized execution-user binding and, in a shared Session visible to other users, an explicit sharing grant.

Strict scoping blocks untrusted or ancestor prompt injection and cross-user leakage.

### Explicit Skill dispatch is live and fail-closed

> Whenever a user explicitly selects a Skill, the harness checks current trust, canonical path boundaries, and body budget on a live read before dispatch without silently retargeting to another source, or errors clearly.

Live fail-closed checks avoid stale copies, silent fallback after trust loss or deletion, and silent budget overflow.

### Reading trust never elevates execution privilege

> Whatever Workspace Resources a Session reads, Project command policy, approval mode, sandbox confinement, and Vault boundaries remain unchanged.

Reading declarative text never authorizes code execution.

### Open Trace history stays immutable

> Whatever disk edits or trust changes occur, resuming an open Trace preserves recorded session metadata verbatim without rewriting history, while trust loss blocks new live reads and instruction changes apply only in a new context.

Immutability protects append-only replay, fidelity, and prompt caching while enforcing revocation immediately on live reads.

## Drawbacks
[drawbacks]: #drawbacks

Context-open discovery adds traversal and canonicalization, and nested checkouts use more prompt budget. First-time checkouts need a trust step, and context pinning delays mid-Session `AGENTS.md` edits until compaction or a new Session.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

Reference resolution matches PenguinHarness's file-as-source-of-truth design and removes one-time copying and import. Auto-importing into Agent State fails because copies drift across worktrees and leak across Workspaces. Mid-context `AGENTS.md` reloading breaks prompt caches and open Trace replay.

## Prior art
[prior-art]: #prior-art

Codex CLI established `$CODEX_HOME/AGENTS.md`, root-to-`cwd` `AGENTS.md` with per-directory `AGENTS.override.md`, and `.agents/skills/`. Claude Code established `.claude/skills/` and `disable-model-invocation`. Both resolve repository files in place by reference.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- Default byte caps for instructions, Skill metadata, and explicit Skill bodies need tuning.
- Persistence of remembered trust grants across CLI, desktop, and Server remains open.
- General workspace hooks and workspace MCP servers stay out of scope.

## Future possibilities
[future-possibilities]: #future-possibilities

Session and worktree hooks are specified separately in [PRFC-0017](PRFC-0017-session-hooks.md). Follow-up RFCs may add workspace MCP declarations and per-context provenance views.

---

## Changes

### v1.0.0

- Initial version.
