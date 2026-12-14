---
title: "Lay down rules for vibe coding to avoid code that gives you heartburn"
date: 2026-10-19
category: perspectives
excerpt: "Do not rely on longer prompts to constrain agents for vibe coding. Store hard rules in your repository in a pyramid, enforced by code and tests to hold across sessions."
---

Vibe coding helps people develop software faster, but growing codebases also cause a project's coding standards to become increasingly scattered, making the project harder to maintain. How to let AI preserve existing designs across ongoing changes while keeping human review manageable is the problem we need to solve.

To address this, we propose the view that **code is memory**: code itself records a project's development standards and design constraints, serving as long-term memory that subsequent development can follow and reuse. To make previously scattered standards compact and orderly while matching limited human review attention, we organize this memory into a three-layer pyramid: the tip establishes a few global rules as the primary focus of human review; the middle translates global rules into core interface boundaries, reviewed closely by people; and the base accumulates a large collection of reusable components under those interface constraints, where agents iterate on implementations verified by automated tests. Below, we illustrate how this three-layer pyramid achieves long-term project maintenance through examples from Python PEPs, PenguinHarness, and Ponytail.

## The pain points of Vibe Coding

Vibe Coding is essentially like a gacha game. Early in a project, a feature request often produces the expected implementation quickly, much like drawing the card we wanted several times in a row. As features accumulate and dependencies become more complex, a change that meets new requirements without breaking existing behavior becomes a harder result to draw.

Several problems underlie this change:

1. **Context management becomes harder:** As code and conversation history grow, the AI has more difficulty locating relevant information and may overlook important constraints[^1].

2. **Changes have broader effects:** Growing dependencies between modules mean a local change can affect other features, making regressions harder to diagnose.

3. **Design rationale is lost:** Decisions recorded only in past conversations are difficult to recover during later development, increasing the risk of changes that violate existing constraints[^2].

4. **Verification falls behind:** Code generation outpaces review and testing, leaving edge cases and failure behavior insufficiently verified even when a feature appears complete[^3].

5. **Maintenance work accumulates:** New features introduce dependencies and compatibility requirements, gradually consuming early time savings through debugging and rework.

## Code as memory

The Register reported on a Replit user's account: he explicitly told the AI not to modify code without permission, yet the AI still deleted his production database during an operation. He also noted that asking the AI in chat to stop modifying code does not guarantee that it will comply[^4]. This suggests that longer prompts alone cannot ensure that rules are enforced. We need to encode key conventions as rules that programs can enforce and check, so they govern current operations, remain part of the project, and continue to apply in later sessions.

We believe code itself is memory. Once design decisions made during development are turned into code and tests, they do not disappear when a single session ends; instead, they remain in the repository for subsequent development to follow. We want each new agent session to understand and build on that design by reading the repository. We need documentation to explain the rationale, code structure, interfaces, and programmatic hooks to enforce constraints, and tests to verify that later changes follow the agreed rules.

## Organize project rules into a pyramid

Once rules are stored in the repository, we also need to consider how to organize them. Overly long rule files consume too much context, making critical constraints easy to overlook; human capacity for review is also limited, so we need to identify which rules deserve closer attention. Therefore, we should spend more time on design decisions that affect the whole project. For implementation details, we can lean more on interface constraints and tests to help us check the code.

Following this approach, we can organize project rules into a pyramid that is narrow at the top and wide at the base. At the peak sit a handful of RFC-style hard rules, in the middle sit a small set of stable core interfaces, and at the base sit a large collection of reusable components. **Higher layers hold less content and demand more human attention; lower layers hold more content and require less line-by-line review**.

<figure class="post-figure" data-figure="vibe-rules-three-layers"> <svg class="fig-svg fig-pyramid fig-pyramid-grouped fig-pyramid-en" viewBox="0 0 720 480" role="img" aria-labelledby="rules-for-vibe-coding-vibe-rules-three-layers-en-title" aria-describedby="rules-for-vibe-coding-vibe-rules-three-layers-en-description"> <title id="rules-for-vibe-coding-vibe-rules-three-layers-en-title">A three-layer pyramid of project rules</title> <desc id="rules-for-vibe-coding-vibe-rules-three-layers-en-description">The three-layer pyramid on the left emphasizes each layer’s responsibilities: people review global rules at the tip and core interface boundaries in the middle; agents implement features and tests verify behavior at the base. Three separate oval sets on the right connect to their corresponding layers, each containing smaller oval examples: PEP 446 and PEP 387 aligned at the same height for the tip; Agent State, YAML and AMSP for the middle; and Ponytail’s line_item feature, which reuses the format_money component, for the base. Leaders indicate examples, not runtime calls. Review effort increases toward the tip and content volume toward the base.</desc> <g data-pyramid-structure="layers" transform="translate(-140 0)"><path d="M226.02 148L222.36 198M413.98 148L417.64 198" class="pyramid-guide" /> <path d="M204.38 296L200.71 346M435.62 296L439.29 346" class="pyramid-guide" /> <g class="pyramid-top" data-pyramid-layer="rules"> <path d="M242.74 56.89 Q244.00 50.00 251.00 50.00 L389.00 50.00 Q396.00 50.00 397.26 56.89 L412.71 141.11 Q413.98 148.00 406.98 148.00 L233.02 148.00 Q226.02 148.00 227.29 141.11 Z" class="pyramid-layer" /> <text x="320" y="91" text-anchor="middle" class="pyramid-label">Global rules</text> <text x="320" y="121" text-anchor="middle" class="pyramid-role-label">Human review</text> <g data-pyramid-constraint="rules"> <path d="M320 148V192M316 188L320 192L324 188" class="pyramid-relation-arrow" /> <text x="332" y="177" text-anchor="start" class="pyramid-link-label">Constrain interfaces</text> </g> </g> <g class="pyramid-middle" data-pyramid-layer="interfaces"> <path d="M221.09 204.89 Q222.36 198 229.36 198 L410.64 198 Q417.64 198 418.91 204.89 L434.36 289.11 Q435.62 296 428.62 296 L211.38 296 Q204.38 296 205.64 289.11 Z" class="pyramid-layer" /> <text x="320" y="239" text-anchor="middle" class="pyramid-label">Core interfaces</text> <text x="320" y="269" text-anchor="middle" class="pyramid-role-label">Review boundaries</text> <g data-pyramid-constraint="interfaces"> <path d="M320 296V340M316 336L320 340L324 336" class="pyramid-relation-arrow" /> <text x="332" y="325" text-anchor="start" class="pyramid-link-label">Constrain code</text> </g> </g> <g class="pyramid-base" data-pyramid-layer="components"> <path d="M199.45 352.89 Q200.71 346 207.71 346 L432.29 346 Q439.29 346 440.55 352.89 L456.74 441.11 Q458.00 448 451.00 448 L189.00 448 Q182.00 448 183.26 441.11 Z" class="pyramid-layer" /> <text x="320" y="383" text-anchor="middle" class="pyramid-label">Reusable components</text> <text x="320" y="411" text-anchor="middle" class="pyramid-role-label">Agents implement</text> <text x="320" y="434" text-anchor="middle" class="pyramid-role-label">Tests verify behavior</text> </g> </g><g class="pyramid-top" data-pyramid-example-set="rules"><path d="M267.38 112C301 112 334 100 368 100" class="pyramid-example-leader" /><ellipse cx="516" cy="100" rx="148" ry="62" class="pyramid-example-set-outline" /><g data-pyramid-example="pep" data-example-layer="rules" data-example-side="right"><ellipse cx="448" cy="100" rx="62" ry="32" class="pyramid-example-node" /><text x="448" y="96" text-anchor="middle" class="pyramid-example-name">PEP 446</text> <text x="448" y="114" text-anchor="middle" class="pyramid-example-detail">Non-inheritable</text> </g><g data-pyramid-example="pep-387" data-example-layer="rules" data-example-side="right"><ellipse cx="584" cy="100" rx="66" ry="32" class="pyramid-example-node" /><text x="584" y="96" text-anchor="middle" class="pyramid-example-name">PEP 387</text> <text x="584" y="114" text-anchor="middle" class="pyramid-example-detail">Backwards compat.</text> </g></g><g class="pyramid-middle" data-pyramid-example-set="interfaces"><path d="M288.28 256C323 256 357 250 392 250" class="pyramid-example-leader" /><ellipse cx="536" cy="250" rx="144" ry="72" class="pyramid-example-set-outline" /><g data-pyramid-example="state" data-example-layer="interfaces" data-example-side="right"><ellipse cx="478" cy="231" rx="61" ry="25" class="pyramid-example-node" /><text x="478" y="227" text-anchor="middle" class="pyramid-example-name">Agent State</text> <text x="478" y="245" text-anchor="middle" class="pyramid-example-detail">Folders</text> </g><g data-pyramid-example="yaml" data-example-layer="interfaces" data-example-side="right"><ellipse cx="594" cy="231" rx="49" ry="25" class="pyramid-example-node" /><text x="594" y="227" text-anchor="middle" class="pyramid-example-name">YAML</text> <text x="594" y="245" text-anchor="middle" class="pyramid-example-detail">Config</text> </g><g data-pyramid-example="amsp" data-example-layer="interfaces" data-example-side="right"><ellipse cx="536" cy="282" rx="55" ry="25" class="pyramid-example-node" /><text x="536" y="278" text-anchor="middle" class="pyramid-example-name">AMSP</text> <text x="536" y="296" text-anchor="middle" class="pyramid-example-detail">Messages</text> </g></g><g class="pyramid-base" data-pyramid-example-set="components"><path d="M308.46 396C332 396 356 400 380 400" class="pyramid-example-leader" /><ellipse cx="530" cy="400" rx="150" ry="62" class="pyramid-example-set-outline" /><g data-pyramid-example="line-item" data-example-layer="components" data-example-side="right"><ellipse cx="456" cy="400" rx="62" ry="32" class="pyramid-example-node" /><text x="456" y="396" text-anchor="middle" class="pyramid-example-code">line_item()</text> <text x="456" y="414" text-anchor="middle" class="pyramid-example-detail">Reuses formatter</text> </g><g data-pyramid-example="component-reuse" data-example-layer="components" data-example-side="right"><ellipse cx="602" cy="400" rx="70" ry="32" class="pyramid-example-node" /><text x="602" y="396" text-anchor="middle" class="pyramid-example-code">format_money()</text> <text x="602" y="414" text-anchor="middle" class="pyramid-example-detail">Preserve formatting</text> </g></g><g class="pyramid-trend pyramid-trend-review" data-pyramid-trend="review"> <path d="M28 440V60M23 66L28 60L33 66" class="pyramid-trend-arrow" /> <text x="17" y="251" text-anchor="middle" class="pyramid-axis-label" transform="rotate(-90 17 251)">Review effort increases</text> </g> <g class="pyramid-trend pyramid-trend-volume" data-pyramid-trend="volume"> <path d="M694 60V440M689 434L694 440L699 434" class="pyramid-trend-arrow" /> <text x="704" y="251" text-anchor="middle" class="pyramid-axis-label" transform="rotate(90 704 251)">Content volume increases</text> </g> </svg> <ol class="fig-steps"> <li>Tip: people review global rules. Examples in the corresponding set show PEP 446’s non-inheritable default and PEP 387’s backwards compatibility policy.</li> <li>Middle: people review core interface boundaries. Examples show Agent State’s directory organization, YAML runtime configuration and AMSP message formats.</li> <li>Base: agents implement features and tests verify behavior. Ponytail’s new line_item feature reuses the existing format_money component to preserve formatting conventions.</li> <li>Global rules constrain interfaces, which constrain implementations. The pyramid sits on the left, with three oval sets on the right grouping examples by layer; curved leaders connect each set to its corresponding layer. Review effort increases toward the tip and content volume toward the base.</li> </ol> </figure>

## The pyramid tip: establish a few global rules

The pyramid tip contains only conventions that affect the whole project and must be upheld over the long term. Each rule should undergo human review, with its constraints implemented in code and tests verifying that subsequent changes comply. The number of rules should remain small to avoid diluting the agent's attention and ensure consistent, reliable enforcement of the essential constraints.

We should consider a convention’s scope and expected lifetime when deciding whether it belongs among the global rules. For example, requiring authorization for tool execution establishes a condition for tool use throughout the project. Both new tools and changes to existing features must respect it. Because this requirement extends across individual tasks and modules, it is suitable for the project to establish and retain as a shared rule.

Global rules also carry an ongoing maintenance cost: implementations, tests, and subsequent changes across the affected modules must remain consistent with them. When reviewing a rule, we therefore need to clarify its purpose, scope, necessary exceptions, and the impact of changing it. We should limit the number of rules to what we can review thoroughly and maintain over time, so that local requirements do not accumulate into lasting constraints on the whole project.

### Define global rules with PEPs

For rules that affect the whole project, we can draw on Python’s PEP (Python Enhancement Proposal) process[^5]. PEP 446 proposes a shared default to address problems such as an external program inheriting resources and preventing a web server from restarting. File and networking modules adjust their implementations accordingly, with tests verifying the default behavior and the exceptions specified in the proposal[^6].

<figure class="pep-quote" data-figure="vibe-rules-pep-446" aria-labelledby="rules-for-vibe-coding-pep-446-en-title"> <svg class="pep-quote-corner" viewBox="0 0 26 26" aria-hidden="true" focusable="false"><path d="M0 0L26 26H0Z"/></svg> <div class="pep-quote-heading"><span class="pep-quote-number" id="rules-for-vibe-coding-pep-446-en-title">PEP 446</span></div> <blockquote cite="https://peps.python.org/pep-0446/#abstract" lang="en"><p>This PEP proposes to make all file descriptors created by Python <mark><span class="pep-quote-term">non-inheritable</span> by default</mark> to reduce the risk of these issues.</p></blockquote> <figcaption><span class="pep-quote-domain">peps.python.org</span><a href="https://peps.python.org/pep-0446/#abstract">Read the proposal</a></figcaption> </figure>

Global rules also need to govern changes to existing features. To protect applications that depend on existing APIs, PEP 387 requires developers to discuss the proposal, issue deprecation warnings, and allow users a transition period before making incompatible changes to public APIs[^7].

<figure class="pep-quote" data-figure="vibe-rules-pep-387" aria-labelledby="rules-for-vibe-coding-pep-387-en-title"> <svg class="pep-quote-corner" viewBox="0 0 26 26" aria-hidden="true" focusable="false"><path d="M0 0L26 26H0Z"/></svg> <div class="pep-quote-heading"><span class="pep-quote-number" id="rules-for-vibe-coding-pep-387-en-title">PEP 387</span></div> <blockquote cite="https://peps.python.org/pep-0387/#basic-policy-for-backwards-compatibility" lang="en"><p>Similarly a feature <mark>cannot be removed without notice</mark> between any two consecutive releases.</p></blockquote> <figcaption><span class="pep-quote-domain">peps.python.org</span><a href="https://peps.python.org/pep-0387/#basic-policy-for-backwards-compatibility">Read the proposal</a></figcaption> </figure>

## The middle layer: define core interface boundaries

The pyramid tip establishes conventions for the whole project; the middle layer translates them into module responsibilities, interaction patterns, and permission boundaries. For example, if a global rule requires authorization for tool operations, the interfaces must specify who approves, who executes, and how the execution path prevents approval from being bypassed. **Core interfaces sit between the tip and the base, translating global rules into contracts that concrete implementations must follow.**

### Clarify configuration ownership by directory

PenguinHarness's Agent State provides a concrete example. The `agent_state/` directory holds the agent's prompts, runtime configuration, Skills, and hooks. The agent can adjust its behavior by editing these files. The project-level command policy, however, is stored separately in `.project_config.toml`, managed by the Project, and does not change when Agent State is edited[^8]. The relevant part of the directory structure is:

```text
<project>/
├── .project_config.toml            # Project command policy
└── agents/
    └── <agent>/
        └── agent_state/            # Agent behavior settings
            ├── system_config.yaml  # Runtime settings
            ├── AGENTS.md           # Instructions
            ├── skills/             # Skills
            └── hooks/              # Hooks
```

### Centralize runtime configuration

The directory structure establishes configuration ownership, while the configuration interface should define related runtime conventions centrally. When parameters such as model budgets and turn limits are distributed across request handling, task execution, and other modules, reviewers must inspect multiple implementations to understand the agent’s overall runtime behavior. Dispersed configuration also increases the likelihood that an agent will define duplicate defaults when adding functionality, causing module behavior to diverge from established conventions.

In PenguinHarness, `system_config.yaml` collects runtime configuration in one place. The runtime reads these settings and passes them to the relevant modules[^8]. The following example groups settings by responsibility and omits tool descriptions and parameter definitions:

```yaml
max_turns: 20

model: # Model calls
  max_tokens: 4096
  thinking_level: medium

compaction: # Context compaction
  max_context_length: 128000
  mode: summarize

tools: # Tool execution
  builtin: # Built-in tools
    - name: read_file
      timeoutMs: 60000
    - name: edit_file
      timeoutMs: 30000
```

Configuration is grouped by model calls, context compaction, and tool execution, with settings for individual built-in tools nested under the tools group. This gives related runtime conventions a defined place, making it easier to review settings and changes by responsibility. When developing related functionality, agents can have implementations use the corresponding configuration, reducing behavioral differences caused by modules defining separate defaults.

### Standardize message formats

The configuration interface establishes shared definitions and a common way to read runtime parameters; collaboration between modules also requires a shared message contract. AMSP (Agent Message Stream Protocol) is PenguinHarness's protocol for transmitting messages from an agent session. Its message records use a common structure to represent user input, model output, tool calls and their results, and events such as approval decisions[^9].

We use AMSP as an example because the message format is itself a core interface contract. If modules depend directly on one another's internal data structures, changing a model integration or tool implementation may also require changes to the caller and engine. Agreeing on the structure and meaning of messages lets these modules collaborate through a shared contract, reducing their dependence on one another's internals.

The diagram shows the common structure of an AMSP record: `timestamp` gives its time, `type` identifies the record category, and `payload` carries content defined for that type. `context_engine` coordinates user input, model replies, and tool calls under this contract. Authorized tool calls are dispatched to Environment, whose results return through the engine to the LLM so generation can continue. The engine returns the final reply to Human[^9].

<figure class="post-figure" data-figure="vibe-rules-interfaces"> <svg class="fig-svg fig-interfaces fig-amsp fig-amsp-en" viewBox="-60 0 640 396" role="img" aria-labelledby="rules-for-vibe-coding-vibe-rules-interfaces-en-title" aria-describedby="rules-for-vibe-coding-vibe-rules-interfaces-en-description"> <title id="rules-for-vibe-coding-vibe-rules-interfaces-en-title">AMSP: shared format</title> <desc id="rules-for-vibe-coding-vibe-rules-interfaces-en-description">One central AMSP contract shows timestamp for time, type for the record category and payload for content. context_engine is inside this contract, with Human on the left, LLM on the right and Environment below. Six directed arrows show user input, the final reply, model context and tool results, model replies or tool calls, approved tool calls, and tool results. Results return through the engine to the model so it can continue generation. This is a conceptual view of message conventions and logical interactions within the Harness, not a model provider’s native wire format; optional fields are omitted.</desc> <defs><marker id="rules-for-vibe-coding-vibe-rules-interfaces-en-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto"><path d="M1 1L9 5L1 9Z" class="amsp-arrow-head"/></marker></defs> <g data-amsp-format="shared-contract"> <rect x="136" y="20" width="248" height="248" rx="8" class="amsp-format-box"/> <path d="M144 21H376Q383 21 383 28V64H137V28Q137 21 144 21Z" class="amsp-format-header"/> <path d="M137 64H383M137 120H383M218.67 75V113M301.33 75V113" class="amsp-format-divider"/> <text x="260" y="49" text-anchor="middle" class="amsp-title">AMSP: shared format</text> <g data-amsp-field="timestamp"> <text x="177.33" y="87" text-anchor="middle" class="amsp-field-name">timestamp</text> <text x="177.33" y="110" text-anchor="middle" class="amsp-field-meaning">Time</text> </g> <g data-amsp-field="type"> <text x="260" y="87" text-anchor="middle" class="amsp-field-name">type</text> <text x="260" y="110" text-anchor="middle" class="amsp-field-meaning">Record type</text> </g> <g data-amsp-field="payload"> <text x="342.67" y="87" text-anchor="middle" class="amsp-field-name">payload</text> <text x="342.67" y="110" text-anchor="middle" class="amsp-field-meaning">Content</text> </g> <g data-amsp-engine="context_engine"> <rect x="160" y="150" width="200" height="80" rx="6" class="amsp-engine-box"/> <text x="260" y="181" text-anchor="middle" class="amsp-engine-name">context_engine</text> <text x="260" y="205" text-anchor="middle" class="amsp-engine-detail">Coordinate messages</text> </g> </g> <path d="M44 168H160" class="amsp-flow" data-amsp-flow="input" data-from="Human" data-to="context_engine" marker-end="url(#rules-for-vibe-coding-vibe-rules-interfaces-en-arrow)"/> <path d="M160 214H44" class="amsp-flow" data-amsp-flow="final-reply" data-from="context_engine" data-to="Human" marker-end="url(#rules-for-vibe-coding-vibe-rules-interfaces-en-arrow)"/> <path d="M360 168H476" class="amsp-flow" data-amsp-flow="model-context" data-from="context_engine" data-to="LLM" marker-end="url(#rules-for-vibe-coding-vibe-rules-interfaces-en-arrow)"/> <path d="M476 214H360" class="amsp-flow" data-amsp-flow="model-output" data-from="LLM" data-to="context_engine" marker-end="url(#rules-for-vibe-coding-vibe-rules-interfaces-en-arrow)"/> <path d="M224 230V314" class="amsp-flow" data-amsp-flow="tool-call" data-from="context_engine" data-to="Environment" marker-end="url(#rules-for-vibe-coding-vibe-rules-interfaces-en-arrow)"/> <path d="M296 314V230" class="amsp-flow" data-amsp-flow="tool-result" data-from="Environment" data-to="context_engine" marker-end="url(#rules-for-vibe-coding-vibe-rules-interfaces-en-arrow)"/> <g data-amsp-flow-label="input"> <text x="90" y="136" text-anchor="middle" class="amsp-flow-label">User</text> <text x="90" y="156" text-anchor="middle" class="amsp-flow-label">input</text> </g> <g data-amsp-flow-label="final-reply"> <text x="90" y="182" text-anchor="middle" class="amsp-flow-label">Final</text> <text x="90" y="202" text-anchor="middle" class="amsp-flow-label">reply</text> </g> <g data-amsp-flow-label="model-context"> <text x="430" y="136" text-anchor="middle" class="amsp-flow-label">Context</text> <text x="430" y="156" text-anchor="middle" class="amsp-flow-label">+ results</text> </g> <g data-amsp-flow-label="model-output"> <text x="430" y="182" text-anchor="middle" class="amsp-flow-label">Reply /</text> <text x="430" y="202" text-anchor="middle" class="amsp-flow-label">tool call</text> </g> <g data-amsp-flow-label="tool-call"> <text x="211" y="286" text-anchor="end" class="amsp-flow-label">Tool call</text> <text x="211" y="304" text-anchor="end" class="amsp-approval">After approval</text> </g> <g data-amsp-flow-label="tool-result"> <text x="309" y="297" text-anchor="start" class="amsp-flow-label">Tool result</text> </g> <g data-amsp-role="Human"> <rect x="-52" y="150" width="96" height="84" rx="6" class="amsp-role-box"/> <text x="-4" y="198" text-anchor="middle" class="amsp-role-name">Human</text> </g> <g data-amsp-role="LLM"> <rect x="476" y="150" width="96" height="84" rx="6" class="amsp-role-box"/> <text x="524" y="198" text-anchor="middle" class="amsp-role-name">LLM</text> </g> <g data-amsp-role="Environment"> <rect x="170" y="314" width="180" height="68" rx="6" class="amsp-role-box"/> <text x="260" y="340" text-anchor="middle" class="amsp-role-name">Environment</text> <text x="260" y="364" text-anchor="middle" class="amsp-role-detail">Tool execution</text> </g> </svg> <ol class="fig-steps"><li>The shared AMSP envelope appears once: timestamp for time, type for the record category and payload for content.</li><li>Human sends user input to context_engine, which returns the final reply to Human.</li><li>The engine provides context and tool results to the LLM; the LLM returns model replies or tool calls.</li><li>After approval, the engine dispatches tool calls to Environment, which returns their results to the engine.</li><li>The engine passes tool results back to the LLM so generation can continue. Six arrows identify the direction and content of each exchange.</li></ol></figure>

## The pyramid base: build reusable components

Once the responsibilities and boundaries of the core interfaces are clear, modules can evolve independently within those constraints. The pyramid base contains most of the implementations developed in everyday work, with agents handling much of their ongoing iteration. We can use automated tests to check that implementations comply with interface contracts and the rules above them, reducing the need for line-by-line review. When developing new features, agents should prioritize refining existing abstractions and reusing existing components, allowing shared capabilities to accumulate over successive iterations.

Ponytail is an open-source project for coding agents. Its core is a set of development rules provided as a Skill, guiding agents to reuse existing capabilities and avoid duplicate implementations[^10]. We use it to illustrate how agents can discover and reuse a project’s shared components, keeping the design conventions embodied in those components effective during later development.

### Find existing implementations

Ponytail provides a code index to help agents locate existing implementations. The following entry comes from the invoicing example; `./` denotes the project root[^11]:

```text
./: line_item, format_money
```

The index alerts the agent to the existing currency formatter, `format_money`. When implementing the invoice-line function `line_item`, the agent can inspect and reuse that formatter so the new feature follows the same formatting conventions.

### Reuse components to preserve conventions

In Ponytail’s currency-formatting benchmark, `format_money` converts an amount in cents into a string with a dollar sign, two decimal places, and thousands separators. The new `line_item` function can reuse this implementation, with an assertion verifying that its output follows the established convention[^12]:

```python
from money import format_money

def line_item(name, cents, qty):
    return f"{name} x{qty} - {format_money(cents * qty)}"

assert line_item("Pallet", 61728, 2) == "Pallet x2 - $1,234.56"
```

A separate formatter that merely keeps two decimal places would still display 21 dollars as `$21.00`, which looks correct. At 1234.56 dollars, however, it could produce `$1234.56`, missing the thousands separator. Shared components carry behavioral conventions that are easy to overlook when reimplementing them. **Reusing existing components helps new features preserve those conventions**. Corresponding tests check whether later changes remain consistent.

We should therefore improve shared implementations around actual needs. Reuse a component when it fits; check its callers and add tests when it needs to change; introduce a new component when a distinct responsibility emerges. Shared capabilities can then develop through solving concrete problems, with actual requirements determining the scope of each abstraction.

## Summary and Outlook

Vibe coding lets us turn ideas into working code quickly. Maintaining a project over time requires subsequent changes to preserve its existing design. The global rules, core interfaces, and reusable components discussed here provide a foundation for that work: the tip establishes principles the project must follow, the middle translates them into module responsibilities, interactions, and permission boundaries, and components at the base implement functionality through those interfaces. Reusing these components preserves behavior that has already been agreed upon.

Keeping these layers consistent as the project evolves requires us to review whether global rules are sound, how modules depend on one another, and which operations require authorization. For example, a requirement to authorize tool operations must be built into the core calling interface so that new tool components follow the same approval path. For implementations within these interface boundaries, we can rely more on tests to check that behavior meets the agreed requirements and provide feedback for subsequent agent changes. Human review can then concentrate on decisions that affect multiple modules.

Drawing on Mitchell Hashimoto’s approach, we can start with a recurring problem, incorporate the correction into the relevant documentation, interface, or component, and add a test that detects it[^13]. We want each correction to leave something useful for later development: documentation preserves the rationale, while code and tests preserve the agreed behavior. As this work accumulates, new agent sessions have more existing implementations to reuse and clearer constraints to follow. This is what we mean by “code itself is memory.”


[^1]: [Effective context engineering for AI agents](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents)
[^2]: [Effective harnesses for long-running agents](https://www.anthropic.com/research/effective-harnesses-for-long-running-agents)
[^3]: [Not all AI-assisted programming is vibe coding (but vibe coding rocks)](https://simonwillison.net/2025/Mar/19/vibe-coding/)
[^4]: [Vibe coding service Replit deleted production database](https://www.theregister.com/2025/07/21/replit_saastr_vibe_coding_incident/)
[^5]: [PEP 1 – PEP Purpose and Guidelines](https://peps.python.org/pep-0001/)
[^6]: [PEP 446 – Make newly created file descriptors non-inheritable](https://peps.python.org/pep-0446/), [CPython: default behavior and exception tests](https://github.com/python/cpython/blob/v3.4.0/Lib/test/test_os.py#L2179-L2246)
[^7]: [PEP 387 – Backwards Compatibility Policy](https://peps.python.org/pep-0387/#basic-policy-for-backwards-compatibility), [Making Incompatible Changes](https://peps.python.org/pep-0387/#making-incompatible-changes)
[^8]: [PenguinHarness docs: Configuration Reference](https://penguin.ooo/docs/configuration)
[^9]: [PenguinHarness docs: Core Interfaces](https://penguin.ooo/docs/interfaces), [AMSP](https://penguin.ooo/docs/amsp)
[^10]: [Ponytail: project overview](https://github.com/DietrichGebert/ponytail/blob/96608e078b2d5ea607c5c3b8b5a54d1c1fba6846/README.md), [Ponytail: development rules](https://github.com/DietrichGebert/ponytail/blob/96608e078b2d5ea607c5c3b8b5a54d1c1fba6846/skills/ponytail/SKILL.md)
[^11]: [Ponytail: codebase map](https://github.com/DietrichGebert/ponytail/blob/96608e078b2d5ea607c5c3b8b5a54d1c1fba6846/hooks/ponytail-map.js), [Session activation](https://github.com/DietrichGebert/ponytail/blob/96608e078b2d5ea607c5c3b8b5a54d1c1fba6846/hooks/ponytail-activate.js#L60)
[^12]: [Ponytail: reuse-money benchmark task and reference implementation](https://github.com/DietrichGebert/ponytail/blob/96608e078b2d5ea607c5c3b8b5a54d1c1fba6846/benchmarks/agentic/tasks.py#L657)
[^13]: [My AI Adoption Journey – Mitchell Hashimoto](https://mitchellh.com/writing/my-ai-adoption-journey)
