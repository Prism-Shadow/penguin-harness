# PRFC-0016 Agent Context Network

[中文版](PRFC-0016-agent-context-network.zh.md)

- Feature Name: `agent-context-network`
- Start Date: 2026-12-19
- Category: Meta
- Related: [PRFC-0022](./PRFC-0022-rfc-invariant.md)

## Summary
[summary]: #summary

This RFC defines the **Agent Context Network**: a four-node system connecting **RFCs**, **Reference and Changelog**, **Decision Trajectory**, and compiler-AST **Analyzers**. Each node owns a clear authority boundary and resolves across revisions to the other three through stable anchors, change links, and verification ledgers. Reading this RFC tells an agent how to recover recorded, accessible rationale behind any decision at the right revision, and how to compress large codebases or pull requests losslessly over declared structural facts via deterministic AST projection rather than hand-authored Markdown tables.

## Motivation
[motivation]: #motivation

Humans and agents fail on the same two context problems in a growing codebase.

First, behavioral contracts, durable constraints, release history, and decision rationale blur together. Consider a host that records a Session, binds a bot to its ID, and restarts before the first run. The binding survives, yet no execution history (Trace) exists to resume. "Create a Session" and "resume a Session" both sound plausible. Minting a fresh ID leaves the bot pointing at the old ID; resuming assumes a Trace that does not exist. The caller lacks one current contract fact: **a Session can have an identity before it has a history.** Meanwhile, a maintainer needs to know why bindings target logical Sessions across implementations, an upgrading user needs to know what changed in a release, and a reviewer needs the counterexample that proved minting a fresh ID broke bot replies. Putting all four answers in one document obscures current contracts and leaves obsolete debates looking active.

Second, architectural understanding breaks down at scale. When asked to explain a 50,000-line codebase or review a multi-library pull request, agents often skim files and paste a hand-written Markdown table or pseudo-code flow into chat. That shortcut fails silently: a deleted route, broken dependency binding, or leaked internal export leaves the table unchanged, while the agent's own curse of knowledge fills missing edges and hides boundary leaks behind tidy summaries.

Treating contracts, durable design, causal decision records, and compiler-AST projections as one linked network solves both problems without duplicating authority.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### The four nodes of the Agent Context Network

| Node | Primary concern | Authoritative source | What it excludes |
| --- | --- | --- | --- |
| **RFC** | What must survive a rewrite, and why? | Design RFCs and named invariants ([PRFC-0022](./PRFC-0022-rfc-invariant.md#guide-level-explanation)) | Rollout plans, source code permalinks, per-change fix logs |
| **Reference & Changelog** | What is the current caller contract, and what changed in each release? | Authoritative public declarations / code pages (Reference) and per-change release records (Changelog) | Rejected patches, design debate, private rationale |
| **Decision Trajectory** | What problem, counterexample, objection, or trade-off drove a material decision, and when should it be revisited? | Pull request discussions and structured causal decision records anchored to revisions and changes | Current caller contracts, raw private transcripts, secrets |
| **Analyzer** | What is the real structure, wiring, and boundary health of the code at a given revision? | Compiler-AST-backed structural projection (`source -> Domain IR -> verified view`, such as VIL) | Hand-authored intuitive summaries, hardcoded module narratives, unverified prose |

**Specification** answers a separate question: which outcomes are required, forbidden, or left open? State that answer in the node that owns the rule. It need not become a fifth document.

### Walkthrough 1: One Session bug across all four nodes

Return to the restarted host whose bot is bound to a Session ID with no Trace.

- **Reference** gives the smallest contract distinction that lets a caller pick the right call:

  > For a new Session, omit `sessionId` from `createSession`. To rebuild a recorded Session that never ran and has no Trace, pass its original `sessionId` to `createSession` so existing bindings still reach it. If this Agent already has a Trace for that ID, creation under that ID fails. Use `resumeSession` instead.

  (This example illustrates contract writing; it does not define the Session API.)

- **Changelog** records the user-facing change for the release that ships it, with an unambiguous link to the originating change and migration guidance when breaking, without copying design rationale.
- **RFC** states the durable cross-implementation rule: why a binding names a logical Session rather than a transient runtime object, and which design alternatives were rejected.
- **Decision Trajectory** records the shipped decision's causal chain: the failure report (problem), the bot missing replies under the new ID (counterexample), the objection against silently minting a new ID (rebuttal), the switch to preserving `sessionId` before the first Trace (correction), the retry trade-off, and the revisit condition.
- **Analyzer** projects the repository AST at the target revision to show which modules inject or bind `Session`, which routes expose `createSession` and `resumeSession`, and whether any caller bypasses the boundary (for example, as an `@unexpected` diagnostic).

These are four concerns, not four mandatory edits on every change. A mechanical edit that preserves contract, design, and architectural boundaries needs no update to the first three nodes; a material ownership or boundary refactor still records its decision in the Decision Trajectory and surfaces in the Analyzer.

### Walkthrough 2: Reviewing a multi-library PR with a removed guard

Suppose a developer asks an agent to review a 60-file pull request in a 50,000-line TypeScript repository that refactors authentication and dependency injection. Unknown to the author, removing one shared middleware also drops a route guard in an unchanged consumer package via a transitive re-export.

An agent following this RFC does **not** skim the diff and paste a hand-written Markdown table of "Component / Responsibility / Key Exports" into chat. Instead, the agent:

1. Runs a compiler-AST **Analyzer** (such as VIL or an equivalent tool) against the effective build inputs of both the review **base** and **head** revisions, using the same extraction rules (`source -> Domain IR -> verified view`).
2. Compares the extracted structural relationships and diagnostics across both revisions (including affected dependencies and dependents beyond directly edited files), surfacing the removed guard anchored to the **base** revision and the newly unguarded consumer route or `@unexpected` diagnostic anchored to the **head** revision.
3. Presents the navigable, verifiable projection (or its generated diff output) with exclusions and statically unresolved bindings explicitly labeled, so the developer can drill straight to the exact `base` and `head` declarations.
4. Links the moved boundaries to the PR's **Decision Trajectory** and any governing **RFC** invariants so the developer can distinguish intentional changes from accidental regressions.

The developer gets lossless compression over the declared structural scope: compact to read, backed by compiler evidence on the right side of the diff, and linked directly to causal history.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 1. Four nodes and authority boundaries

Give every fact one authoritative home for its scope and revision:

- **Reference (current caller contract).** Specifies observable behavior for a single API at a given revision. If two reasonable readings lead to different calls, cleanup, or recovery, state the smallest distinction that lets the caller choose. If multiple outcomes are permitted and the distinction matters, state what the caller cannot assume (for example, accepting a caller-supplied ID does not imply safe retries). Place the contract on the public declaration in the change that owns the behavior, make the first sentence useful alone, and omit what the type signature already settles. Code pages (whether hand-authored or generated, such as API references or Harness Map code pages) present these authoritative declarations without independently redefining rules.
- **Changelog (user-facing release history).** Records user-facing changes per release, scoped to affected areas, with an unambiguous link to the originating change and its decision record, plus migration guidance whenever a change is breaking. A changelog excludes design rationale, rejected alternatives, and snapshots of current codebase state that silently go stale.
- **RFC (cross-implementation design and invariants).** Records rules shared across APIs or implementations, durable trade-offs, and named invariants ([PRFC-0022](./PRFC-0022-rfc-invariant.md#guide-level-explanation)). An RFC stays stable and implementation-independent: it omits rollout schedules, verbatim interface dumps, and source code permalinks. A separate protocol specification is warranted only when independent implementers must agree on wire details that evolve separately from the design (for example, an RFC requires reconnecting without replaying a command, while a wire specification defines retry identifiers). Affected Reference entries cite the governing RFC or specification version and clause, explaining caller consequences without independently redefining the rule.
- **Decision Trajectory (causal rationale).** Records *why* each material decision moved from initial proposal to its current state, distinguishing **draft**, **shipped**, and **superseded** decisions. A decision record captures the chosen outcome, why it was chosen, supporting evidence (problem, counterexample, objection/rebuttal, correction), and any consequential trade-off or revisit condition. It lives in pull request discussions, commit histories, or a structured causal trajectory ledger anchored to revisions and changes. A design proposal does not establish shipped availability, and a passing test shows one observed outcome rather than a contract promise. If a shipped release contradicts a documented contract, flag the discrepancy and any safe workaround, then fix the implementation or revise the contract explicitly.
- **Analyzer (live structural truth).** Computes structural relationships and diagnostics deterministically from real compiler syntax trees and symbol/type resolution over pinned build inputs (`source -> Domain IR -> verified view`). It owns verifiable structural facts at a given revision: dependency edges, interface implementations, DI wiring, middleware/guard wraps, state or I/O ownership, and boundary violations.

### 2. Revision-pinned cross-node lookup

Every cross-node traversal begins by **pinning the subject and revision** (a specific declaration, release change, projected edge, or RFC version and clause at a specific revision or base/head diff pair), then resolving outward through objective anchors:

1. **Reference / Source to Decision Trajectory.** Resolve a declaration at its target revision to the decision record(s) covering the rule under investigation, via revision-pinned anchors or a trajectory index. Preserve the pull request or change identifier in merge and squash commit subjects so `git blame` and commit history serve as a reliable fallback when no explicit anchor exists, taking care to distinguish the decision that introduced the rule from later mechanical edits or unrelated repairs. For an unmerged pull request, read its open PR description, branch commits, and draft trajectory directly.
2. **Changelog to Decision Trajectory.** Follow the Changelog entry's unambiguous link to the originating change and its decision record whenever the reason behind a release delta is needed.
3. **Reference to RFC.** Follow the governing RFC version, clause, and named invariant cited by the Reference entry when cross-implementation constraints apply.
4. **Analyzer to Source, Reference, and Trajectory.** Every projected relationship and diagnostic carries revision-pinned evidence pointing to exact declarations on the appropriate revision (`base` for removals, `head` for current or added edges). From that declaration, read its Reference contract and resolve to its Decision Trajectory or governing RFC to judge whether the edge is an intentional exception or a defect.
5. **RFC to Decision Trajectory and Analyzer (reverse lookup kept off the RFC).** Because RFCs link only to sibling RFCs or permanent external specifications, reverse links live on the non-RFC side: trace an RFC version and clause to its decision rationale through the RFC's own revision pull requests or trajectory index, and trace an RFC invariant to live implementation evidence through the Analyzer's mapped checks and diagnostics.

### 3. Agent retrieval protocol

Choose the entry node from the question, pin the subject and revision first, and traverse only the edges needed to satisfy the stop condition:

| Question the agent faces | Entry node | Required traversal | Stop condition |
| --- | --- | --- | --- |
| What is the current caller contract or failure recovery rule? | **Reference** | Read the declaration / code page at the target revision; follow cited **RFC** version and clause only if cross-API semantics apply. | Caller action and disallowed assumptions are clear; stop before reading decision history. |
| What changed in version X, and what breaks on upgrade? | **Changelog** | Read the release entries and breaking migration guidance; follow the originating change link to **Decision Trajectory** only if *why* is needed. | Exact behavioral delta and migration steps are confirmed. |
| Why was this design or fix chosen, or why was alternative B rejected? | **Decision Trajectory** (via **Reference** / **Changelog** / **Source**) | Pin the subject and revision; resolve via change link, trajectory index, or `git blame` fallback to the matching decision record (draft, shipped, or superseded), reading chosen outcome, evidence, trade-off, and revisit condition; if cross-implementation, read the governing **RFC** (`Rationale and alternatives`). | Recorded counterexample, trade-off, status, and revisit condition are recovered. |
| What constraint must survive rewriting module M? | **RFC** | Read `## Invariants` and `## Reference-level explanation` of the governing RFC(s); check live structural bindings via the **Analyzer**'s mapped checks, and behavioral guarantees via the **Reference** and executable tests. | Applicable invariants are enumerated and verified against current boundaries and contracts. |
| What are module M's real dependencies, guards, or boundary smells? | **Analyzer** | Run the compiler-AST Analyzer over pinned build inputs at the target revision, inspect covered relationships, diagnostics, exclusions, and unresolved labels, drill down via revision-pinned evidence, and resolve to **Decision Trajectory** / **RFC** to classify exceptions vs defects. | Every reported edge and diagnostic is backed by AST evidence at that revision. |
| How do I brief a developer on a large codebase or multi-module PR? | **Analyzer** + **Decision Trajectory** | Run the **Analyzer** on pinned review **base** and **head** build inputs with identical extraction rules; compare extracted relationships and diagnostics (covering affected dependencies and dependents on both sides, or disclosing exclusions); pair the navigable projection or diff with **Decision Trajectory** and **RFC** links explaining why boundaries moved. | Developer has a verified, revision-pinned projection or structural diff plus causal links, with no hand-authored table substituting for structure. |

**Compound incidents and broken trails.** When one incident spans multiple questions (such as an upgrade regression), enter each applicable node in order: **Reference** for immediate caller safety, **Changelog** for release deltas, **Decision Trajectory** for causal rationale, and **RFC** / **Analyzer** for durable constraints and live boundaries. If a mechanical reformat or rename obscures `git blame`, step past the mechanical commit and try alternate edges (such as the Changelog link or trajectory index) before stopping. When a trail genuinely ends or a private ledger is inaccessible, report the exact stop point (revision, missing link, or inaccessible ledger) and **never fabricate decision rationale**.

### 4. Analyzer projection contract and lossless compression

An Analyzer provides **lossless structural compression over a declared scope** when it satisfies five conformance requirements:

1. **Deterministic compiler-AST extraction (`source -> Domain IR -> verified view`).** Extract a typed intermediate model directly from real compiler syntax trees and symbol/type resolution over pinned effective build inputs (such as a specific `tsconfig` or module graph at revision R) and pinned extraction rules. Never embed hardcoded per-module narratives or hand-written flow summaries inside the analyzer.
2. **Declared coverage, revision-pinned evidence, and explicit disclosure.** Define which structural relationships and diagnostics are in scope (for example, DI bindings, middleware/guard wraps, state/I/O ownership, or cross-package imports). Every in-scope relationship and diagnostic must remain recoverable through the top-level view and its drill-down, backed by evidence anchored to the analyzed revision. Filtered details (such as trivial CRUD helpers or passive DTOs omitted from high-level views) and statically unresolved facts (such as dynamic or runtime-selected bindings) must be **labeled explicitly** rather than silently dropped or guessed.
3. **Drift sensitivity over covered facts (`diag = diff`).** Any change to a **covered fact** in the effective build inputs must deterministically alter the extracted relationships or diagnostics. For pull requests, compare extracted relationships and diagnostics between pinned **base** and **head** inputs (including affected dependencies and dependents on both sides, or disclosing exclusions) rather than diffing arbitrary prose.
4. **Visible, unwhitewashed diagnostics.** Real structural violations within scope (such as circular dependencies, undeclared cross-package imports, internal re-export leaks, or unowned environment/I/O access) must stay visible in the analyzer's ledger (for example, as `@unexpected` entries in VIL's `LiterateLedger`), never suppressed or claimed away to fabricate a clean count.
5. **Navigable delivery and honest fallback.** Deliver the projection in a navigable form matching the channel: an interactive viewer when available (keeping drill-down links live), or the Analyzer's generated projection or diff verbatim in plain-text channels such as PR comments or logs. When no Analyzer exists yet for a target domain, build or run a minimal compiler-AST extractor for the needed structural relationships; if that is infeasible within the current task, state explicitly that no verified projection exists and direct the developer to the small set of authoritative source entry files.

**No hand-authored substitutes for structural evidence.** When explaining architecture, module wiring, dependency boundaries, or PR boundary deltas to a developer, an agent **must not** replace a verified Analyzer projection with a hand-authored Markdown table, symbol inventory, or invented pseudo-code flow. Analyzer-generated Markdown or text is valid; hand-authored substitutes are not. Short prose or small tables remain valid only to frame findings, compare design options, or answer narrow contract questions, and every claim about live code structure must cite verified Analyzer evidence (while normative requirements cite Reference or RFC).

*Non-normative verification practice.* When authoring a new extractor, projects may supplement compiler fidelity checks with a blind-reader check (asking an independent reviewer without source access to reconstruct architecture from rendered and comment-stripped views) to catch unreadable projections. That check evaluates clarity; conformance itself rests on the five compiler-backed requirements above.

### 5. Decision retention and privacy boundary

Keep Decision Trajectory records complete for material choices, concise, and public-safe:

- Record one concise, public-safe entry for every **material decision** (covering chosen designs as well as rejected alternatives): the chosen outcome, why it was chosen, supporting evidence (problem, counterexample, objection, correction), its status (**draft**, **shipped**, or **superseded**), and any consequential trade-off or revisit condition. A few sentences in an existing pull request discussion can suffice; purely mechanical edits that preserve contracts, design, and boundaries need no decision record.
- Strictly separate public nodes from private operational data across **all four nodes**, including Analyzer projections, diagnostics, and drill-down targets. Public RFCs, References, Changelogs, PR descriptions, published Decision Trajectories, and public Analyzer outputs must never expose raw private agent transcripts, local filesystem paths, internal hostnames, private URLs, private inputs, non-public source files, session UUIDs, or credentials.
- Propose shared design changes separately from implementation pull requests, revising the governing RFC when one already exists.

## Invariants
[invariants]: #invariants

### Callers can act without the decision history

> Even if the Decision Trajectory disappears, the Reference and the specifications it cites must still let a caller choose a supported action.

This property binds caller usability strictly to the Reference and its cited specifications. A pull request or causal ledger may explain how a bug was exposed, yet if only that history explains how to recover or which call is safe, the contract is incomplete. Breaking this invariant forces every caller and agent to mine history before writing routine code.

### One authoritative home per rule

> However a rule is restated or rendered across surfaces, within a given scope and revision it has one authoritative node in the Agent Context Network, and other nodes cite that authority rather than independently redefining it.

A single-API contract is authored in the Reference, a user-visible release delta in the Changelog, a cross-implementation constraint in its RFC (or cited protocol specification), causal rationale in the Decision Trajectory, and live structure in the Analyzer. Generated code pages or caller-facing summaries may present consequences without becoming rival authorities; independently redefining rules across nodes guarantees silent divergence as the system evolves.

### Structural projections are deterministic, covered, and falsifiable

> Whenever a covered structural relationship or diagnostic changes in the analyzed compiler inputs, the Analyzer projection must deterministically reflect that change, keep all in-scope facts and explicitly labeled unresolved boundaries recoverable with revision-pinned evidence, and never be replaced by a hand-authored summary.

Hand-authored Markdown tables cannot detect drift (`diag = diff`) and hide unexamined boundaries behind plausible prose. Tying lossless compression to declared compiler-AST coverage, explicit exclusion and unresolved labels, revision-pinned evidence, and visible diagnostics keeps compressed architectural context verifiable and safe for developers to act on.

### Public context excludes private transcripts, paths, and secrets

> Regardless of which public node or Analyzer output is published, no public artifact in the Agent Context Network may expose raw private agent transcripts, private operational inputs, private paths or sources, or credentials.

Public RFCs, References, Changelogs, PR descriptions, published Decision Trajectories, and public Analyzer projections or drill-down links carry distilled contracts, durable constraints, sanitized causal summaries, and public structural evidence only. Breaking this boundary leaks private data and buries signal under unedited operational noise.

## Drawbacks
[drawbacks]: #drawbacks

- **Analyzer authoring cost.** Building and maintaining compiler-AST extractors requires upfront engineering effort compared to improvising a Markdown summary in chat.
- **Imperfect history trails.** Later refactors can obscure fallback `git blame` trails, and private ledgers may be unreachable to external readers, so a future maintainer may occasionally have to rediscover a local trade-off. If rediscovering it would break another implementation, that constraint belongs in an RFC.
- **Discipline across four surfaces.** Contributors and agents must avoid putting rationale into Changelogs, redefining RFC rules inside Reference entries, or substituting hand-authored tables when no verified Analyzer view exists.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **Why four nodes instead of three?** A three-node model (Reference, RFC, Decision Trajectory) leaves live architectural truth unowned. Neither Reference pages nor RFCs can cheaply answer what actually imports, wraps, or violates boundaries across 50,000 lines at revision R. Adding **Analyzer** closes that gap with compiler-AST evidence, while grouping **Reference and Changelog** separates current caller contracts from release deltas without proliferating top-level surfaces.
- **Why forbid hand-authored architecture tables when generated Markdown is allowed?** The flaw lies in unverified authorship, not the Markdown format. Hand-written summaries go stale silently and omit unseen transitive edges; an Analyzer emitting verified Markdown or interactive views derives every edge from pinned compiler inputs so covered drift is mechanically detectable.
- **Why not write a separate specification document for every API?** A parallel specification duplicates the Reference and invites contradictions. Keep a rejected alternative in an RFC only when the contrast explains a lasting constraint; in the Reference, state "do not retry after this failure" rather than "we once considered retries."
- **Why not publish raw agent transcripts as the Decision Trajectory?** Raw transcripts mix private inputs, dead-end debugging noise, and outdated tool output. A concise, status-tagged causal decision record preserves signal at a fraction of the token cost while enforcing the privacy boundary.
- **Cost of doing nothing.** Agents keep burning context windows reading raw files to emit unverifiable summary tables, callers keep digging through PR comments to guess recovery rules, and maintainers keep re-litigating settled trade-offs.

## Prior art
[prior-art]: #prior-art

- [PRFC-0022](./PRFC-0022-rfc-invariant.md#guide-level-explanation) establishes named, citable invariants inside RFCs so later designs, implementations, and analyzers can check durable properties by name.
- Architecture Decision Records (ADRs) capture point-in-time design choices and trade-offs, though flat ADR lists often blur durable invariants with superseded local history; separating RFC invariants from status-tagged Decision Trajectories distinguishes what must still hold from how a choice evolved.
- Compiler-backed documentation and verification tools (such as TypeScript AST API extractors, Twoslash verified samples, and VIL's declarative AST projection and `LiterateLedger`) show that computing structure directly from syntax trees makes covered drift detectable.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- How should a Reference spanning several supported releases indicate that a guarantee differs between them without duplicating full entries?
- What minimal machine-readable metadata should map an RFC's named invariants to Analyzer checks across languages so invariant drift fails CI automatically?
- Out of scope for this RFC: standardizing the concrete storage backend or UI hosting of a Decision Trajectory ledger, and prescribing a single Analyzer syntax, viewer, or programming language.

## Future possibilities
[future-possibilities]: #future-possibilities

- Generated Reference entries and Harness Map code pages can embed revision-pinned declaration anchors directly so agents traverse from a published symbol to its decision record without falling back to `git blame`.
- Automated PR review pipelines can attach Analyzer structural diffs (`diag = diff` and newly introduced diagnostics) across base and head revisions alongside the PR description so human reviewers inspect verified boundary deltas first.
- Multi-repository context graphs can link RFC invariants, AST projections, and causal decision records across companion packages and plugins under the same four-node contract.

---

## Changes

### v1.0.0

- Define the four-node Agent Context Network (RFC, Reference and Changelog, Decision Trajectory, Analyzer), revision-pinned cross-node lookup, material decision retention, the lossless compiler-AST projection contract, and the prohibition against hand-authored substitutes for structural evidence.
