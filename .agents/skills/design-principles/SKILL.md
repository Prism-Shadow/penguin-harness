---
name: design-principles
description: Use when you have to choose between options for PenguinHarness and nobody has said which - where code or a setting belongs, whether to add a field, option or rule, what to do with old data, how far a fix should reach, what the interface should show. Durable principles, each with the side to take in a conflict and a counterexample.
---

# Design principles

Find the principles the options touch, and take the option that breaks none. In the PR, name the principle you decided by. When two still disagree, or none applies, go to [`empirical-research`](../empirical-research/SKILL.md). What success means is in [`project-goals`](../project-goals/SKILL.md).

## Principles

### Files are the truth

People and Agents must be able to read, edit and copy everything that shapes a run. Code assembles and shows it.
Conflict: over a convenient fallback, an explicit value written to the file once.
Counterexample: a model setting missing from the file is filled in from a built-in list at run time, so an upgrade changes a Project nobody edited.

### An Agent edits itself, never its limits

Prompts, Skills and memory are the Agent's to improve. Sandbox rules, keys, models and approvals sit where it cannot write.
Conflict: a limit means what it says. No exception for our own commands, even when work stops.
Counterexample: read-only mode that lets one trusted command write.

### The engine stays small and neutral

The engine runs the loop. It knows no vendor, no model and no feature. What can be separated is a plugin; a rule belongs to the layer that owns it.
Conflict: fix the owning layer, even in another package, rather than guard against it here.
Counterexample: a special case for one provider in the engine.

### Least structure that works

Every option, gate, layer and setting must be understood and kept working for years. Add one only if it guards a promise to the user or a boundary.
Conflict: accept a small, known, written-down cost over machinery that removes it. Of two features, ship the smaller complete one and add the rest when asked.
Counterexample: a loader, a second mode and a setting to save a one-time download.

### Record a fact once

Every reader of a stored format carries each field forever. Derive what existing records already say, and extend an existing structure before adding a parallel one.
Conflict: when the fact is nowhere and each reader guesses it, record it once at its source.
Counterexample: a new reason value for something the next record shows.

### Nothing fails or disappears silently

People can only act on what they are told. An unknown input is handled or listed as ignored; an unsupported case is named where the user meets it.
Conflict: over a quiet guess, a plain refusal that says what to do.
Counterexample: a channel that never receives messages and never says so.

### Work and choices survive

Running work, unsent text and saved settings belong to the user. What they deleted stays deleted.
Conflict: an update waits until work is idle, rather than interrupt it to be current sooner.
Counterexample: a restart for a new version while a conversation is running.

### Break cleanly, migrate what people would miss

Code for old formats is a cost for years; two live formats are worse.
Conflict: if only a little convenience is lost, break, and write what changes and how to recover. If people would lose data or see different numbers, migrate once, and keep that code until the next major version. The owner decides each case.
Counterexample: an alias kept for a name no one outside uses.

### Fix the cause, everywhere it occurs

A fix in one place leaves the same fault for the next person to report.
Conflict: a larger change that ends one fault everywhere, over a small one with a follow-up. A new ability is different: it can wait for its own change.
Counterexample: a rendering fault repaired in the chat and left in the file preview.

### Quality, cost and speed move together

A gain in one that is paid for by another is not yet a gain. Request prefixes stay stable so they are cached; tests and trials cost money and minutes too.
Conflict: take the cheapest evidence that still settles the question, with a limit set before you start.
Counterexample: a flagship model called on every push when a cheap one takes the same path.

### Quiet, consistent interface

One look, from shared parts. Show what the reader needs to act; motion, colour and text change only when something did.
Conflict: over a new pattern, what the nearest page or a well-known tool already does. Remove before you add.
Counterexample: a tooltip that repeats the label.

### Claims rest on evidence

A result is a behaviour someone observed, in the real product or a test of what the user meets. Opinions and invented figures are not results.
Conflict: over a finished look, say "not measured".
Counterexample: a test that repeats a constant from the source.
