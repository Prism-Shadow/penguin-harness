# PRFC-0051 Floe: Native UI in Replies

[中文版](PRFC-0051-floe.zh.md)

- Feature Name: `floe`
- Start Date: 2026-12-22
- Category: Modules & Plugins
- Related: [PRFC-0003](PRFC-0003-plugin.md)

## Summary
[summary]: #summary

Floe is the language an Agent uses to put native UI in a reply: tags inside ordinary Markdown for figures, charts, steps, timelines, questions, forms and small calculators. A reply is data. The client parses it, evaluates its expressions within fixed bounds, and draws it with its own components. No code from a model runs anywhere. Every surface that cannot draw shows the same reply as readable text.

## Motivation
[motivation]: #motivation

A reply with six figures, a trend and a choice is poor prose. The existing block format, one JSON object in a code fence, solves part of this. JSON costs a model many tokens, is worthless until its last bracket arrives, cannot sit inside text, and cannot compute: a savings calculator needs every point written out for every setting of the slider.

Models have written JSX in Markdown millions of times. A language close to that needs a short guide instead of training, so it can work with any model a user connects, small ones included. That is the bar here: PenguinHarness does not train the models it runs.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

A reply stays Markdown. A line that starts with the tag of a known component begins a block.

```
Three nights fit your budget.

<State nights={3} />
<Card title="Hotel, Kyoto" source="Booking.com" asOf="2026-12-20">
  <Row>
    <Stat label="Per night" value={180} format="usd" />
    <Stat label="Total" value={nights * 180} format="usd" />
  </Row>
  <Slider label="Nights" bind="nights" min={1} max={10} />
  <Callout tone="warning" show={nights > 5}>Over your budget.</Callout>
</Card>

I would book the first two nights now.
```

- **Block.** A component on the page. It is visibly an object, set apart from prose, and drawn in the theme the user chose. The author says what a thing is (`tone="warning"`, `format="usd"`), never how it looks.
- **State.** Named values declared by `State` or by a control's `bind`. The reader changes them; every expression that names them follows.
- **Expression.** What stands in braces: arithmetic, comparison, a fixed set of functions, lists. It computes a value and can do nothing else.
- **Evidence.** A figure can carry its source and date. A change shows the value before, the value after and the difference. A chart always has its table.
- **Answer.** A choice, a form or a button writes text into the message box. The user sends it.
- **Evolution.** The report of a self-evolution run is a component, because it makes a claim: scores before and after, the check, the outcome.

An Agent learns the language from a Skill. Its system prompt holds one line that says when to read it.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Reading a reply

Recognition is by line and by name. A tag begins a block only at the start of a line, outside a code fence, and only when it names a known component. Everything else, unknown tags and HTML included, is Markdown and is shown as it was written. A reply about JSX is therefore not a reply in Floe.

Reading never fails. Any text has a tree, and so does any prefix of it:

- an open tag is closed by the end of the text, or by the closing tag of its parent;
- an attribute that is still being written is withheld, and a list that is still being written gives its finished items;
- a closed node keeps its identity as the text grows, so a drawn block does not flicker or lose what the reader entered;
- a broken attribute costs that attribute, a component that cannot be drawn shows its text, and neither costs the rest of the reply. Each problem is reported with its line and with how to write it.

Reading is tolerant where the meaning is clear. A name from a common UI library that means the same thing is read as the Floe name.

### Expressions

The language owns its expressions: they are parsed and evaluated by the reader, never handed to the host language. They read own properties of plain data, call only listed functions, and have no assignment, no statement and no recursion. Every evaluation has a step limit and a size limit. Past a limit the value is unknown, and an unknown value is shown as unknown.

### Where a reply is shown as text

The text form is part of the language, not of each surface. The terminal, the messaging channels and any client without a renderer use the same conversion: figures keep their number, change, source and date; a chart becomes its table; steps become a list; a question becomes numbered options. A surface that prints as text arrives holds a block until it closes.

### Turning it off

Floe is a plugin. When its module is off, the Web App shows the text form. When its Skill is removed from an Agent, that Agent is no longer taught the language. A reply already written stays readable in both cases.

### Agents that existed before Floe

A new Agent has Floe from the start. An Agent made before its Project had Floe is offered it, once, above the text box where the user talks to it. The notice says what changes and that one Skill is added to this Agent. Nothing is written to an Agent before the user accepts, and accepting is an ordinary plugin installation on that Agent. "Not now" is remembered for the user's account. The Plugins page offers Floe in every case.

The offer is not made to an Agent that has Floe or is newer than Floe in its Project, to a user who cannot install plugins on it, or in a Project where Floe is off. It gives way to any other notice above the text box.

### Next to A2UI

Both formats draw. An Agent that has both guides uses Floe, and the Floe guide says so. A2UI keeps what Floe does not have: weather, clocks and countdowns, system resources, and a checker script.

## Invariants
[invariants]: #invariants

### A reply is data

> Nothing in a reply is executed: a client reads it, evaluates bounded expressions over its state, and draws its own components.

This is what lets any model, in any Agent, with any input in its context, write UI without a sandbox. One exception, however useful, would require one.

### Every reply can be read as text

> For any reply and any prefix of one there is a text form that shows its content without markup.

A reply outlives the client that drew it. It is read in a terminal, in a chat app, in a Trace, and after the plugin is gone.

### The user speaks for the user

> No component sends a message or starts an action; it fills the message box, and the user sends.

Text written by a model can be steered by what the model has read. A block that could act on its own would let a web page act as the user.

## Drawbacks
[drawbacks]: #drawbacks

- The catalog is a ceiling. A reply can hold only what the components express: no diagram of a new kind, no animation, no custom layout.
- The product now has two block formats, and new components must choose one.
- Each reply with a block costs one read of the guide on first use in a conversation, and the tags cost more tokens than the same prose.
- Tolerance hides mistakes from the author. The problems are reported to whoever checks, but a model does not see them on its own.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **Extend the JSON blocks.** They are strict and already drawn. They cannot be drawn while they stream, cannot hold Markdown and other blocks naturally, and would need an expression format inside strings.
- **Let the model write real code and sandbox it.** This removes the ceiling. It needs an isolated runtime in every client and a bridge to native components, gives nothing to the terminal and the messaging channels, and makes safety a property of the sandbox. A user who needs a real application has workbenches, which are reviewed code.
- **Teach the language in every system prompt.** Every request would pay for it, also in the many conversations that never need a block. One line and a Skill read on demand cost far less.
- **Use a hook that adds the guide to a message.** It would put a visible notice into every conversation.

Without this, Agents keep writing tables for everything, or HTML pages that no other surface can read.

## Prior art
[prior-art]: #prior-art

OpenAI's Intelligent UI (2026) made the same first choice: Markdown with JSX tags, implicit closing, stable identity while streaming, native components. It then goes further in two directions, and Floe does not follow.

- Their replies hold JavaScript, compiled on a server and run in a sandbox that drives native components over a bridge, with inline HTML as an escape hatch. They can therefore build things nobody put in a catalog: a game, a simulation, a new kind of picture. Floe cannot. It can compute a value from state and nothing more.
- Their models are trained after the fact to judge when UI helps and what looks good. Floe has a page of guidance and relies on the components for looks. Judgement will vary with the model.

In return, Floe needs no sandbox and no server step, works with any model, and has a text form for every reply. That fits a harness that runs on the user's own machine and is read from a terminal, a phone chat and a browser.

A2UI contributed the trusted catalog, answers that return as text, and one conversion to text shared by every surface. MDX showed that people and models write tags in Markdown without effort; it also executes them, which is the part left out here.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- Whether A2UI's remaining widgets move into Floe, and its format is then only read, not taught.
- Whether an Agent should be told about problems in its own last reply.
- An uninstall leaves no trace on an Agent. A removal made in the Web App closes the offer for that account; one made elsewhere cannot be told from an Agent that never had Floe.

Not goals: running model code, HTML in blocks, live data in a block.

## Future possibilities
[future-possibilities]: #future-possibilities

Components contributed by plugins, with their text form. Diagrams. Blocks that a later message in the conversation can update.

## Changes
[changes]: #changes

### v1.0.0

- Initial version: block recognition, state and bounded expressions, reading any prefix, the text form, answers that fill the message box, the `Evolution` report, and the offer to Agents that existed before.
