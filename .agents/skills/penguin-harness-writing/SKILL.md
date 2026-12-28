---
name: penguin-harness-writing
description: Use every time you draft, edit, translate or review a PenguinHarness PR title or description, documentation, blog post or landing copy. This includes opening or updating a pull request after coding, READMEs, guides, API references, specs, RFCs, changelogs and release notes. Write and check the text yourself.
---

# Writing for PenguinHarness

Apply this skill each time you write, including when you open a PR after coding or update
its verification results. Draft, translate and review the text yourself. Do not delegate to
another model or agent, request a writing API key or send drafts to a writing service.
Stay within the requested scope. For review-only requests, report findings and leave the text unchanged.

## Decide what the reader needs

Start with the question the reader came to answer. Read the relevant diff, design, source
or original evidence. Check the surrounding page and its required format. Separate what
ships today, what the change proposes and what was actually observed. If evidence is
missing, narrow the claim or flag the gap. Ask when the missing fact changes the meaning.

Before cutting a passage, identify who acts, under what conditions and in what order.
Preserve who owns the result, what must or may happen, what cannot happen, and any
exceptions, side effects or failure consequences. If the reader could take the wrong
action, add the missing fact. Place a surprising constraint and its reason beside the
step it affects. Link to the full explanation where it is maintained.

For example, “Retry resends the message” leaves a reader wondering whether it will appear
twice. “Retry reuses the unfinished input without adding another user message” answers that
question. An API caller needs one more detail. If the Session is idle and has no input
to retry, the server returns `409 nothing_to_retry` and starts no Task.

Lead with the point. Give each paragraph one job and put the actor near the verb.
Replace “improves reliability” with the failure that is now prevented. Keep exact names
people can search for. Cut session history, internal deliberation, inflated claims and
sentences that only announce the next paragraph. Leave a clear sentence alone.

## PR descriptions

Read the **whole diff against the target branch** and the applicable PR template, even
when updating an existing PR. Preserve the author's unrelated edits and required checkboxes.

- Write the title and body in English. Name the outcome in the title. In the opening, tell
  the reviewer what went wrong or what the reader needs, what changes and why it works.
  Explain a tradeoff, compatibility impact or remaining risk when it affects the decision.
- In `## Verification`, connect each important claim to a check and its result. Distinguish
  a reproduced failure from a prediction. Name untested cases, skips, failed attempts and
  successful reruns when material. Refresh the evidence after the diff changes.
- Use full links for related issues and PRs. Check the target before promising closure.
  Follow the [implementation PR template](../../../.github/PULL_REQUEST_TEMPLATE.md) in
  the implementation repo. Include any required RFC attestation or UI review evidence.

For example, “Switching conversations discarded unsent files. The Session page now
keeps them while the conversation is hidden.” A matching check would be “I attached a
file in one conversation, switched to another and saw an empty tray. The file was
still there when I switched back.” Only report observations you made or verified.

## Documentation

- **Guides and READMEs.** Start with the task and prerequisites. Name the actual command
  or UI entry point. Put warnings before irreversible actions. Show how to tell it worked
  and how to recover from a likely failure. Check commands, defaults and translated labels
  against the owning source.
- **API and configuration references.** State accepted inputs, defaults, return distinctions,
  timing, persistence, cancellation and errors where they affect callers. Keep an exception
  next to its rule. Explain what a caller must do next.
- **Specs and RFCs.** Distinguish intended behavior from implementation status. Preserve
  invariants, alternatives and consequences. Follow the design repo's format and the
  [RFC skill](../artspec-rfcs/SKILL.md) where applicable.
- **Changelogs and releases.** Record the change and any required user action. Use the
  [changelog skill](../artspec-changelog/SKILL.md) for structure and the
  [release guide](../penguin-harness-dev/reference/release.md) for release-specific checks.
  Keep the design argument in the PR.

For generated documentation, edit the source and regenerate the affected output.
Prefer stable rules over counts that drift. Date measurements or tie them to a version,
and identify the source and conditions of any baseline.
Use the [site publishing guide](reference/publishing.md) for product help and landing copy.
A short task page's length limit does not apply to a reference manual.

## Blog posts

Choose one claim the reader can evaluate. For a new essay, outline the argument, then
draft it as a whole. Open with the problem or observation that makes the claim matter.
Each section should advance it with a mechanism, example or measurement. Address the
strongest plausible objection where the evidence bears on it. End with what the result
means for the reader. For release news, lead with what readers can now do and how to upgrade.

Distinguish a measurement from an interpretation. Name the baseline, units, method and
limits. A successful installation after a change tells you it finished. To claim that
the installer recovered from a stalled transfer, show the stall, retry and completion
in the same run. Cite the evidence beside the claim. Use figures to explain a sequence
or comparison that readers would struggle to follow in prose.
Follow the [site publishing guide](reference/publishing.md) for categories, bilingual
pairs, citations, figures and local checks.

## Reread before handing over

Compare the draft to its sources, clause by clause. Could a reader now infer a stronger
promise, miss an exception or take the wrong action? Restore anything lost. Check names,
numbers, versions, commands, links and evidence again. For paired texts, compare the
meaning and limits in both directions, then read each language on its own.

Read the opening, headings and transitions in sequence. Remove repetition and fix jumps.
Check the rendered result for broken links, literal formatting marks, clipped text and
misleading emphasis. Apply the checks for the actual deliverable. Keep the review process
out of the finished prose.
