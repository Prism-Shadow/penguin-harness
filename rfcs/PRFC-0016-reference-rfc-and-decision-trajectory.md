# PRFC-0016 Reference, RFC, and Decision Trajectory

[中文版](PRFC-0016-reference-rfc-and-decision-trajectory.zh.md)

- Feature Name: `reference-rfc-and-decision-trajectory`
- Start Date: 2026-12-19
- Category: Meta

## Summary
[summary]: #summary

A caller reads the **Reference** to decide what to do. A maintainer reads an **RFC** to learn what a replacement must preserve and why. A reviewer follows the **decision trajectory** in a pull request to see what changed the author's mind. **Specification** answers a different question: which outcomes are required, forbidden or left open? Write the answer where the rule is defined. It need not be a fourth document.

## Motivation
[motivation]: #motivation

A host records a Session and binds a bot to its ID. The host restarts before the first run. The binding survives, but there is no execution history (Trace) to resume.

“Create a Session” and “resume a Session” both sound reasonable. Creating one with a fresh ID leaves the bot pointing at the old ID. Resuming assumes a Trace that does not exist. The missing fact: **a Session can have an identity before it has a history.**

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

Here is the part of the Reference a host needs to choose a call:

> For a new Session, omit `sessionId` from `createSession`. To rebuild a recorded Session that never ran and has no Trace, pass its original `sessionId` to `createSession` so existing bindings still reach it. If this Agent already has a Trace for that ID, creation under that ID fails. Use `resumeSession` instead.

A human and an agent need the same distinction. Neither needs the discarded patches. This example illustrates how to write a contract; it does not define the Session API.

**Where does the rejected idea go?** Consider “just mint a new ID.”

- The Reference gives the consequence that changes the call: keep the old ID to keep the binding.
- If several implementations must agree, their RFC explains why a binding names the logical Session rather than a particular runtime object.
- The PR can show what exposed the mistake: the Task ran under the new ID, but the bot was listening under the old ID. The reply never arrived.

These are three questions, not three required edits.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### How much is enough?

If two reasonable readings lead to different calls, cleanup or recovery, add the smallest distinction that lets the caller choose. If both outcomes are permitted and the difference matters, say what the caller cannot assume. For example, accepting an ID does not by itself promise that retrying creation is safe.

Put the answer on the public declaration in the change that owns the behavior. Make the first sentence useful alone. Explain ownership, timing or failure only where they change the answer. If the type already settles the question, do not paraphrase it.

### Who owns the specification?

Give each rule one authoritative home for its scope and version.

- For one API, the Reference for that revision specifies the observable contract.
- For a rule shared across APIs, state it once in the governing RFC.
- A protocol can warrant a separate specification when independent implementers need to agree on details that evolve separately from the design. For example, an RFC might require that reconnecting not repeat a command, while a wire specification defines how peers identify a retry.

Cite the applicable version and clause of a shared specification. Each affected entry explains the consequence for its caller without copying the specification. A caller should not have to read a wire format to learn whether to resend a command.

A design proposal does not establish availability. A passing test shows one outcome; it does not make that outcome a promise. If a release contradicts a promise, flag the discrepancy and any safe workaround for affected callers. Fix the implementation or explicitly revise the contract. Do not silently document the bug as the rule.

### How much history survives?

When a rejected approach is tempting, keep the counterexample, the decision and any condition for revisiting it in the PR. A few sentences in existing discussion can suffice. Do not publish raw agent transcripts or private inputs.

With squash merges, keep the PR number in the resulting commit. From the Reference source, follow `git blame` to the commit, then open the PR for the smaller commits and discussion. The original steps need not be ancestors of the squash commit. A later edit can obscure the trail; no caller should depend on recovering it.

A refactor that preserves the contract and design needs no new text. Propose shared design changes separately from implementation. Amend the relevant RFC if one exists.

## Invariants
[invariants]: #invariants

### Callers can act without the decision history

> Even if the decision trajectory disappears, the Reference and the specifications it cites must still let a caller choose a supported action.

A PR may explain how a failure was found. If only the PR explains how to recover, the contract is incomplete.

## Drawbacks
[drawbacks]: #drawbacks

A future maintainer may have to rediscover a local trade-off. If rediscovering it would break another implementation, the shared constraint belongs in the design.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

A separate specification for every API duplicates its Reference. A catalog of rejected plans makes obsolete advice look current. Keep a rejected alternative in an RFC when the contrast explains a lasting constraint. When a retry is unsafe, the Reference should say “do not retry after this failure,” not “we once considered retries.”

## Prior art
[prior-art]: #prior-art

[PRFC-0022](./PRFC-0022-rfc-invariant.md#guide-level-explanation) names durable properties so later designs can cite them.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

How should a Reference spanning several supported releases indicate that a guarantee differs between them?

## Future possibilities
[future-possibilities]: #future-possibilities

A generated entry could link to its declaration at the documented revision, letting readers trace history without a separate index.

---

## Changes

### v1.0.0

- Define where caller contracts, shared rules and the reasons behind individual changes belong.
