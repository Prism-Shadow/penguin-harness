# PRFC-0016 Agent Context Network

[中文版](PRFC-0016-agent-context-network.zh.md)

- Feature Name: `agent-context-network`
- Start Date: 2026-12-19
- Category: Meta
- Related: [PRFC-0022](./PRFC-0022-rfc-invariant.md)

## Summary
[summary]: #summary

This RFC defines the **Agent Context Network**: a four-node system connecting **RFCs**, **Reference and Changelog**, **Decision Trajectory**, and compiler-AST **Analyzers**. Each node owns one distinct question, keeps one authoritative source of truth, and links to the other three through stable anchors, `git blame`, pull requests, and verification ledgers. Reading this RFC tells an agent both how to recover the full causal context behind any decision and how to compress large codebases or pull requests losslessly for developers through deterministic AST projection instead of intuitive Markdown tables pasted into context.

## Motivation
[motivation]: #motivation

Humans and agents fail on the same two context problems when working in a growing codebase.

First, behavioral facts, long-lived rules, release history, and decision rationale blur into one heap. Consider a concrete recovery case: a host records a Session and binds a bot to its ID, then restarts before the first run. The binding survives, yet no execution history (Trace) exists to resume. "Create a Session" and "resume a Session" both sound plausible. Minting a fresh ID leaves the bot pointing at the old ID; resuming assumes a Trace that does not exist. The caller lacks one current contract fact: **a Session can have an identity before it has a history.** Meanwhile, a maintainer needs to know why bindings target logical Sessions across implementations, a user upgrading versions needs to know what changed, and a reviewer wants the counterexample that proved minting a fresh ID broke bot replies. Dumping all four answers into one document makes current contracts unreadable and leaves obsolete debates looking active.

Second, architectural understanding breaks down at scale. When a developer asks an agent to explain a 50,000-line codebase or review a multi-library pull request, agents default to reading files and pasting an intuitive Markdown table or pseudo-code flow into chat context. That habit fails silently:

- **Silent drift.** Removing a route, breaking a dependency binding, or leaking an internal module via `export *` leaves a hand-written summary table untouched.
- **Curse of knowledge.** An agent that just read the source auto-completes missing edges in its head and smooths over ugly boundary leaks, leaving readers with plausible prose that hides defects.
- **Inventory noise.** Ad-hoc tables devolve into file counts, line counts, comma-separated symbol lists, and trivial CRUD methods instead of real dependency, guard, and ownership relationships.

Solving both problems requires treating documentation, decision history, and AST-derived structural projections as one linked network with clear node boundaries.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### The four nodes of the Agent Context Network

Every question an agent or developer asks belongs to one of four nodes:

| Node | Primary question | Authoritative source | What it excludes |
| --- | --- | --- | --- |
| **RFC** | What must survive a rewrite, and why? | Design RFCs and named invariants ([PRFC-0022](./PRFC-0022-rfc-invariant.md#guide-level-explanation)) | Rollout plans, code permalinks, per-PR fix logs |
| **Reference & Changelog** | What is the current caller contract, and what changed in each release? | Public declarations / AST-extracted code pages (Reference) and per-change release entries (Changelog) | Rejected patches, design debate, private rationale |
| **Decision Trajectory** | What problem, counterexample, objection, or trade-off caused this decision, and when should it be revisited? | Pull request discussion and structured causal decision DAGs anchored to commits and PRs | Current caller contracts, raw private transcripts, secrets |
| **Analyzer** | What is the real structure, wiring, and boundary health of the code right now? | Compiler-AST-backed structural projection (`source -> Domain IR -> verified view`, such as VIL) | Hand-written intuitive tables, hardcoded module narratives, unverified prose |

**Specification** answers a separate question: which outcomes are required, forbidden, or left open? Write that answer in the node that owns the rule. It need not become a fifth document.

### Walkthrough 1: One Session bug across all four nodes

Return to the restarted host whose bot is bound to a Session ID with no Trace.

- **Reference** gives the smallest contract distinction that lets a caller pick the right call:

  > For a new Session, omit `sessionId` from `createSession`. To rebuild a recorded Session that never ran and has no Trace, pass its original `sessionId` to `createSession` so existing bindings still reach it. If this Agent already has a Trace for that ID, creation under that ID fails. Use `resumeSession` instead.

  (This example illustrates contract writing; it does not define the Session API.)

- **Changelog** records the user-facing change in past tense for the release that ships it (what changed, scope, PR link, and migration steps if breaking), with no rationale block on disk.
- **RFC** states the durable cross-implementation rule: why a binding names a logical Session rather than a transient runtime object, and what alternatives were rejected at the design level.
- **Decision Trajectory** keeps the causal chain behind that fix: the failure report (problem), the bot missing replies under the newly minted ID (counterexample), the objection against silently creating a new ID (rebuttal), the switch to preserving `sessionId` before first Trace (correction), the trade-off around idempotent retries, and the condition under which the choice should be revisited.
- **Analyzer** projects the real codebase AST to verify which modules inject or bind `Session`, which routes expose `createSession` and `resumeSession`, and whether any caller bypasses the boundary (`@unexpected`).

These are four concerns, not four mandatory edits on every pull request. A contract-preserving refactor updates none of the first three; the Analyzer automatically reflects any structural change.

### Walkthrough 2: Compressing a 50,000-line codebase or large PR

Suppose a developer asks an agent: "Explain how authentication, HTTP guards, and DI modules actually wire together in this 50,000-line repository, and show what PR X changed."

An agent following this RFC does **not** skim files and paste a hand-written Markdown table of "Component / Responsibility / Key Exports" into chat. Instead, the agent:

1. Runs a compiler-AST **Analyzer** (such as VIL or an equivalent AST projection tool) over the target packages to compute a deterministic `Domain IR` and render a verified, layered structural view (`source -> Domain IR -> verified view`).
2. Focuses the top-level view on real domain bonding primitives (interface bindings, dependency injection edges, middleware/guard wraps, state ownership, and cross-package seams), filtering out trivial CRUD getters and passive DTOs.
3. Leaves every real AST boundary violation (circular dependencies, undeclared cross-package imports, `export *` leaks, unowned environment reads) exposed in the analyzer ledger (`@unexpected`).
4. Hands the developer the navigable projection for layered drill-down (from topology down to individual declarations) and links any questioned boundary via `git blame` and PR pointers into the **Decision Trajectory** and governing **RFC**.

The developer receives lossless structural compression: fewer lines to read, zero invented relationships, and direct click-through to the real code and its causal history.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 1. Four nodes and single-source ownership

Give every fact one authoritative home for its scope and revision:

- **Reference (current caller contract).** Specifies observable behavior for a single API at a given revision. If two reasonable readings lead to different calls, cleanup, or recovery, state the smallest distinction that lets the caller choose. If multiple outcomes are permitted and the distinction matters, state what the caller cannot assume (for example, accepting a caller-supplied ID does not imply safe retries). Place the contract on the public declaration in the change that owns the behavior, make the first sentence useful alone, and omit what the type signature already settles. Static or generated code pages (such as AST-extracted API references or Harness Map code pages) project these declarations without inventing parallel rules.
- **Changelog (user-facing change history).** Records what changed in a version in past tense, scoped to affected areas, with full PR/Issue URLs and explicit compatibility migration steps for breaking changes. A changelog entry never records design rationale, rejected alternatives, or snapshots of current codebase state that silently go stale.
- **RFC (cross-implementation design and invariants).** Records rules shared across APIs or implementations, durable trade-offs, and named invariants ([PRFC-0022](./PRFC-0022-rfc-invariant.md#guide-level-explanation)). An RFC stays stable and implementation-independent: it never embeds rollout schedules, full verbatim source interfaces, or source-code permalinks. A separate protocol specification is warranted only when independent implementers must agree on wire details that evolve separately from the design (for example, an RFC requires reconnecting without replaying a command, while a wire specification defines retry identifiers). Cite the governing RFC or specification version and clause from affected Reference entries, explaining the caller consequence without copying the specification.
- **Decision Trajectory (causal rationale).** Records *why* a decision moved from its initial idea to its shipped form as a causal sequence or DAG of typed events: **problem**, **counterexample**, **objection/rebuttal**, **correction**, **trade-off**, and **revisit condition**. It lives in pull request discussions, commit histories, or a dedicated causal trajectory ledger anchored to commits and PRs. A design proposal does not establish shipped availability, and a passing test shows one observed case rather than a contract promise. If a release contradicts a documented contract, flag the discrepancy and any safe workaround, then fix the implementation or revise the contract explicitly.
- **Analyzer (live structural truth).** Computes architectural and boundary views deterministically from the compiler's own AST and type graph (`source -> Domain IR -> verified view`). It owns real-time structural facts: dependency graphs, interface implementations, DI wiring, guard/middleware wrapping, state or I/O ownership, and boundary violations.

### 2. Cross-node link topology

The four nodes form a navigable graph. Every edge uses an objective, machine-checkable anchor:

```text
  [RFC]  <--- cites version & named invariant ---  [Reference]
    ^                                                ^     |
    | checks bindings /                         @open|     | git blame (commit SHA)
    | invariant drift                          symbol|     v
    v                                          anchor|   [Commit -> squash PR #]
[Analyzer] --- source -> Domain IR -> view ---> [Source]   |
                                                           v
  [Changelog] --- full PR URL ------------------> [Decision Trajectory]
```

Follow these linking rules across nodes:

1. **Reference / Source to Decision Trajectory.** On landed changes, preserve the pull request number in merge or squash commit subjects (or map commits to PRs through the trajectory index). From any Reference entry or source declaration, run `git blame` to locate the owning commit, read its PR number, and open the PR or linked Decision Trajectory DAG to inspect the smaller commits, counterexamples, and rebuttals. For an unmerged pull request, read its open PR description, branch commits, and draft trajectory directly.
2. **Changelog to Decision Trajectory.** Every Changelog entry links to its PR via a full URL (never a bare `#N`). Because Changelog entries exclude rationale, an agent needing *why* a release note exists follows that PR link directly into the Decision Trajectory.
3. **Reference to RFC.** When a caller contract reflects a cross-implementation constraint, the Reference cites the governing RFC and named invariant instead of copying the rule.
4. **Analyzer to Source, Reference, and Trajectory.** Every node in an Analyzer projection anchors back to real compiler symbols and file locations (for example, via interactive `@open` drill-down links or symbol coordinates). From a projected edge or `@unexpected` violation, an agent jumps to the source declaration, reads its Reference contract, and uses `git blame` to check whether the Decision Trajectory or RFC intended that edge.
5. **RFC to Analyzer.** Durable architectural constraints declared in an RFC can be bound to Analyzer checks so drift shows up automatically as `diag = diff` or `@unexpected` violations rather than silently accumulating in code.
6. **RFC link hygiene.** RFCs themselves link only to sibling RFCs or permanent external specifications; commit-pinned permalinks and source anchors belong in Reference, Changelog, Decision Trajectory, and Analyzer outputs.

### 3. Agent retrieval protocol

An agent reading this RFC resolves any context question by choosing the right entry node and traversing only the required edges:

| Question the agent faces | Entry node | Required traversal | Stop condition |
| --- | --- | --- | --- |
| What is the current caller contract or failure recovery rule? | **Reference** | Read the declaration / code page; follow cited **RFC** version and clause only if cross-API semantics apply. | Caller action and disallowed assumptions are clear; stop before reading PR history. |
| What changed in version X, and what breaks on upgrade? | **Changelog** | Read the release entries and `Compatibility` sections; follow the PR URL to **Decision Trajectory** only if *why* is needed. | Exact behavioral delta and migration steps are confirmed. |
| Why was alternative B rejected, or why does fix F exist? | **Decision Trajectory** (via **Reference** / source `git blame`) | `git blame` the declaration -> commit SHA -> PR number -> Decision Trajectory (problem, counterexample, objection, correction, revisit condition); if cross-implementation, read the cited **RFC** (`Rationale and alternatives`). | Concrete counterexample, trade-off, and revisit condition are recovered. |
| What constraint must survive rewriting module M? | **RFC** | Read `## Invariants` and `## Reference-level explanation` of the governing RFC(s); verify live structural bindings with the **Analyzer**, and behavioral guarantees against the **Reference** and executable tests. | All applicable invariants are enumerated and verified against current boundaries and contracts. |
| What are module M's real dependencies, guards, or boundary smells? | **Analyzer** | Run the AST analyzer (`source -> Domain IR -> verified view`), inspect relationships and `@unexpected` items, drill down to declarations via symbol anchors, and check `git blame` -> **Decision Trajectory** to classify intentional exceptions vs bugs. | Every active edge and `@unexpected` smell is backed by AST evidence. |
| How do I brief a developer on a 50k-line repo or a large multi-module PR? | **Analyzer** + **Decision Trajectory** | Run the **Analyzer** on the target packages (and across base vs head revisions on a PR, scoped to touched modules and adjacent boundary seams, to emit structural `diag = diff`), keep `@unexpected` smells visible, and pair the view with the **Decision Trajectory** / **RFC** links explaining why boundaries moved. | Developer has a verified, drillable projection plus causal links, with zero hand-written summary tables substituting for structure. |

**Compound incidents and broken trails.** When one incident spans several questions (such as an upgrade regression), enter every applicable node in order: **Reference** for immediate caller safety, **Changelog** for release deltas, **Decision Trajectory** for causal rationale, and **RFC** / **Analyzer** for durable constraints and live boundaries. If a mechanical reformat or rename obscures `git blame`, walk past the mechanical commit (ignoring whitespace or checking parent history) and check alternate edges such as the Changelog's PR URL before declaring the trail ended. Once a trail genuinely ends or an external trajectory ledger is unavailable, report the exact stop point (commit SHA or missing link) and **never fabricate decision rationale**. Callers must still be able to act from the Reference and its cited specifications alone.

### 4. Analyzer projection contract and lossless context compression

To compress complex codebases or pull requests without losing architectural truth, an Analyzer must satisfy five structural rules:

1. **Deterministic AST pipeline (`source -> Domain IR -> verified view`).** Extract a typed intermediate model directly from the compiler's syntax tree and symbol/type resolver (for example, `ts.Program` in TypeScript or package type-checking in Go). Never hardcode per-module narrative tables or invented flow scripts inside the analyzer; the same domain extractor must work across sibling libraries in the repository.
2. **Drift detection (`diag = diff`).** Modifying `src/` (removing an endpoint, changing a DI binding, adding a cross-layer import, introducing `export *`) must deterministically alter the rendered projection or diagnostics. Any summary that stays green when the underlying code breaks is invalid.
3. **Domain primitives and deletion filter.** Model the 2–4 real bonding primitives of the target domain (such as DI bindings, HTTP middleware/guard/route chains, state/table ownership, or compiler pass pipelines). Every line in an architecture view must express a **relationship** extracted from AST, never an isolated directory listing. Filter out trivial CRUD getters/setters, passthrough barrels, and passive DTO interfaces from high-level views; reserve them for single-file drill-down.
4. **Honest ledger accounting (`@unexpected`).** Real AST smells (undeclared cross-library imports, circular dependencies, `export *` leaks, unowned `process.env` or direct I/O bypasses, layer breaches) must stay visibly exposed in the ledger (such as `LiterateLedger` `@unexpected`). Never claim away, ignore, or whitewash real smells to reach a clean count.
5. **Layered drill-down delivery.** Present architecture as a compact, navigable projection (for example, interactive live views with `@open` links) so developers inspect topology first and open exact source declarations on demand. When an interactive viewer is running, open the projection there rather than pasting raw text into chat, which breaks drill-down links. When only a plain-text channel (such as a PR comment or terminal output) is available, emit the Analyzer's generated projection or `diag = diff` verbatim rather than a hand-edited summary.

**When no Analyzer exists yet.** If a repository or domain lacks an Analyzer, author or run a minimal compiler-AST extractor for the domain's bonding primitives and verify it through the two-legged loop below before summarizing architecture. If building an AST extractor is infeasible within the current task, state explicitly that no verified projection exists and direct the developer to the small set of authoritative source entry files rather than fabricating an intuitive Markdown architecture table.

**Explicit prohibition against intuitive context tables.** When explaining system architecture, module wiring, dependency boundaries, or large PR diffs to a developer, an agent **must not** replace a deterministic Analyzer projection with a hand-written Markdown table, a hand-curated symbol list, or an invented pseudo-code flow pasted into context. Specifically, never emit:

- **Metrics disguised as architecture** (file counts, line counts, or static stats dressed up as code or tables);
- **Flat symbol inventories** (comma-separated export lists or isolated class/file listings with no dependency or control-flow edges);
- **Hardcoded narrative flows** (agent-invented step lists that cannot fail when `src/` changes);
- **Fake UI wrappers** (invented navigation labels or folder blocks where the viewer already supports real drill-down links);
- **Whitewashed ledgers** (hiding real boundary smells to make a summary look clean).

Short prose or small tables remain valid only for stating findings, comparing design options, or answering narrow single-API contract questions, and every structural claim they cite must trace back to a verified Analyzer projection or an authoritative Reference/RFC rather than an agent's unverified reading of source files.

**Two-legged verification loop.** Whenever authoring or modifying an Analyzer extractor or changing its domain primitives (not on every routine re-run of an already-verified extractor), verify the projection against author bias (curse of knowledge) on two legs:

1. **Analyzer code reality check.** Inspect the analyzer code itself to confirm it extracts a genuine `Domain IR` from compiler ASTs, contains no hardcoded single-module narratives, and keeps real smells visible in `@unexpected`.
2. **Zero-source blind-reader exam.** Pass *only* the rendered projection to an independent reviewer with zero access to source files (such as a fresh subagent session or human reviewer), in two forms: **comment-stripped** (mechanically removing comments from the rendered output to test whether the projected structure itself carries the architecture) and **full** (testing whether comments add minimal intent rather than compensating for hollow structure). Have the blind reader reconstruct entry points, interface/implementation wiring, guards, control flow, and top architectural risks, marking anything unreadable as `UNKNOWN`. Any `UNKNOWN`, mis-wired edge, or flagged fake-code noise is a defect in the Domain IR or primitive choice, fixed in the analyzer and re-verified. Cap iterations at three rounds; if round three still fails blind reconstruction, stop delivery and revisit the domain primitives with the maintainer.

### 5. Privacy boundary and history retention

Keep Decision Trajectory records concise and public-safe:

- Retain a rejected option in the Decision Trajectory whenever a future contributor or agent is likely to re-invent it. Record the **counterexample**, the **decision**, and the **revisit condition**; a few sentences in an existing PR discussion or a small causal event entry are enough.
- Strictly separate public nodes from private operational data. Never publish raw agent conversation transcripts, local filesystem paths, internal hostnames, private links, session UUIDs, or credentials in an RFC, Reference, Changelog, public PR description, or public Decision Trajectory.
- A refactor that preserves both the caller contract and the shared design requires no edits to Reference or RFC. Shared design changes are proposed separately from implementation PRs, revising the governing RFC when one already exists.

## Invariants
[invariants]: #invariants

### Callers can act without the decision history

> Even if the Decision Trajectory disappears, the Reference and the specifications it cites must still let a caller choose a supported action.

This property binds caller usability strictly to the Reference and its cited specifications. A pull request or causal ledger may explain how a bug was exposed, yet if only that history explains how to recover or which call is safe, the contract is incomplete. Breaking this invariant forces every caller and agent to mine git history before writing routine code.

### One authoritative home per rule

> Within a given scope and revision, each behavioral or architectural rule has one authoritative node in the Agent Context Network, and every other node links to it rather than copying it.

A single-API contract lives in the Reference, a user-visible version delta lives in the Changelog, a cross-implementation rule lives in its RFC (or cited protocol specification), causal rationale lives in the Decision Trajectory, and live structure lives in the Analyzer. Copying rules across nodes guarantees silent divergence as the system evolves.

### Structural projections are deterministic and falsifiable

> Every architectural summary presented as structural truth must be deterministically computed from compiler syntax trees so that changing the source alters the view and unowned boundary violations stay visible, never replaced by an agent's intuitive table or prose summary.

An agent's hand-written Markdown table cannot detect drift (`diag = diff`) and hides curse-of-knowledge blind spots. Requiring deterministic AST projection with honest `@unexpected` reporting guarantees that compressed context remains lossless, verifiable, and safe for developers to act on.

### Public context excludes raw transcripts and secrets

> No public node in the Agent Context Network may include raw private agent transcripts, private operational inputs, or credentials.

Public RFCs, References, Changelogs, PR descriptions, and published Decision Trajectories record distilled contracts, durable constraints, and sanitized causal summaries only. Breaking this boundary leaks private data and buries signal under unedited conversational noise.

## Drawbacks
[drawbacks]: #drawbacks

- **Analyzer authoring cost.** Building and maintaining compiler-AST domain extractors takes upfront engineering effort compared to letting an agent improvise a Markdown summary in chat.
- **Imperfect history trails.** Squash-merge trails and `git blame` links can be obscured by later mechanical refactors, meaning a future maintainer may occasionally have to rediscover a local trade-off. If rediscovering it would break another implementation, that constraint belongs in an RFC.
- **Discipline across four surfaces.** Contributors and agents must resist stuffing rationale into Changelogs, copying specs into Reference entries, or pasting intuitive summary tables when an Analyzer view is missing.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **Why four nodes instead of three?** A three-node model (Reference, RFC, Decision Trajectory) leaves live architectural truth unowned. Neither Reference pages nor RFCs can cheaply answer "what actually imports, wraps, or violates boundaries across 50,000 lines right now?" Adding **Analyzer** as the fourth node closes that gap with deterministic AST projection, while pairing **Changelog** with **Reference** separates "what changed in release V" from "what holds at revision R" without creating a sprawling taxonomy.
- **Why not let agents summarize architecture in Markdown tables?** Hand-written tables appear fast once, then rot silently on the next commit and conceal boundary smells that the agent mentally overlooked. Requiring compiler-AST projection trades one-time extractor cost for repeatable, falsifiable compression.
- **Why not write a separate specification document for every API?** A parallel specification duplicates the Reference and invites contradictions. Keep a rejected alternative in an RFC only when the contrast explains a lasting constraint; in the Reference, state "do not retry after this failure" rather than "we once considered retries."
- **Why not dump full agent transcripts as the Decision Trajectory?** Raw transcripts mix private inputs, dead-end debugging noise, and outdated tool output. A distilled causal trajectory (problem, counterexample, objection, correction, trade-off, revisit condition) preserves decision signal at a fraction of the token cost and preserves privacy.
- **Cost of doing nothing.** Agents keep burning context windows reading raw files to emit unverifiable summary tables, callers keep digging through PR comments to guess recovery rules, and maintainers keep re-litigating settled trade-offs.

## Prior art
[prior-art]: #prior-art

- [PRFC-0022](./PRFC-0022-rfc-invariant.md#guide-level-explanation) establishes named, citable invariants inside RFCs so later designs, implementations, and analyzers can check durable properties by name.
- Architecture Decision Records (ADRs) capture point-in-time design choices and trade-offs, though flat ADR lists often blur durable invariants with superseded local history; splitting RFC invariants from causal Decision Trajectories separates what must still hold from what changed the author's mind.
- Compiler-backed documentation and verification tools (such as TypeScript AST API extractors, Twoslash verified samples, and VIL's declarative AST projection and `LiterateLedger`) demonstrate that keeping structure computed directly from syntax trees prevents documentation drift.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- How should a Reference spanning several supported releases indicate that a guarantee differs between them without duplicating full entries?
- What minimal machine-readable metadata format should link an RFC's named invariants directly to Analyzer checks across multiple languages (TypeScript, Go, Rust) so invariant drift can fail CI automatically?
- Out of scope for this RFC: standardizing the concrete storage backend or UI hosting of a Decision Trajectory ledger, and prescribing a single Analyzer syntax or programming language.

## Future possibilities
[future-possibilities]: #future-possibilities

- Generated Reference entries and Harness Map code pages can attach revision-pinned declaration links so agents traverse from a published symbol directly to `git blame` and its Decision Trajectory without a separate index.
- Automated PR review pipelines can attach Analyzer structural diffs (`diag = diff` and newly introduced `@unexpected` items) alongside the PR description so human reviewers inspect verified boundary deltas first.
- Multi-repository context graphs can cross-link RFC invariants, AST projections, and causal trajectories across companion packages and plugins using the same four-node contract.

---

## Changes

### v1.0.0

- Define the four-node Agent Context Network (RFC, Reference and Changelog, Decision Trajectory, Analyzer), cross-node traversal rules, the agent retrieval and compression protocol, and the ban on intuitive Markdown architecture tables in place of compiler-AST projections.
