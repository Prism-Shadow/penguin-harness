---
title: Introduction
description: What PenguinHarness is, what ships in the box, and where to start.
---

Welcome to the PenguinHarness documentation. PenguinHarness is **open RSI infrastructure**: an open-source agent harness on which agents improve themselves through real work. RSI stands for recursive self-improvement. Its core ability is the RSI Loop: without a better result, the agent does not upgrade. Best for work with many rules that comes back: support bots, small tools, settlements. Anything else gets one quick check. Fully automatic optimization: any model, any algorithm, any benchmark. The model stays fixed; the harness — prompts, Skills, tools, hooks — is what evolves, and every self-evolution algorithm runs on the same Benchmarks, scoreboards and snapshots. It is built as one TypeScript stack, deploys fully locally, runs on as little as a single CPU, and reaches 1000+ online and local models through one gateway.

The model is your choice, and you can change it at any time. Connected directly, OpenAI, Anthropic, Google, DeepSeek, Z.ai, Moonshot and MiniMax are each called through their own API; thinking levels, prompt caching, context length and cost estimates follow [the model you pick](/models). Each conversation has its own model, and you can [switch it](/chat#switch-the-model) partway through. What the agent learned is kept in files and is still there on the next model.

## Get started

Work through these pages in order:

1. [Quickstart](/quickstart): install PenguinHarness with the desktop app, the CLI, Docker or the SDK, and run your first Task.
2. [Key concepts](/concepts): learn the terms these docs use, such as Project, Session, Task and Workspace.
3. [Conversations](/chat): work with an agent in a conversation and follow what it does.
4. [Agents](/agents): create agents and configure their prompts, Skills, memory and tools.
5. [Self-Evolution Workbench](/self-evolution-workbench): measure an agent against a Benchmark and improve it with the self-evolution algorithm of your choice.

## What ships in the box

PenguinHarness is made of these components. They share one data root and one message protocol, so you can mix them freely.

| Component | Package | Description |
| --- | --- | --- |
| SDK | `@prismshadow/penguin-core` | The core engine: the ReAct loop, [AMSP records](/amsp-records) (from `@prismshadow/amsp`), the LLM and Environment [interface contracts](/interfaces), Agent State and Trace. |
| CLI | `@prismshadow/penguin-cli` | The `penguin` command: an interactive REPL, one-shot Task runs, and model and Vault configuration. |
| Server | `@prismshadow/penguin-server` | The Web backend: the HTTP [API and SSE streaming](/server-api), multi-user auth, Project authorization and usage statistics. |
| Web App | `@prismshadow/penguin-web` | The browser UI: multi-session chat, agent management, the plugin library, model configuration, Trace observability and the App Center. |
| Desktop app | `@prismshadow/penguin-desktop` | The Web App as a standalone application for macOS, Windows and Linux. It embeds the server and installs the `penguin` command. |

## The three pillars

PenguinHarness is summed up in one line as **open RSI infrastructure — fully automatic optimization: any model, any algorithm, any benchmark**. It is organized around three concepts: the message protocol, the SDK and the skill library. Each concept carries one pillar:

| Pillar | Meaning |
| --- | --- |
| **Simplest Is the Best** | A deliberately minimal toolset over clean low-level interfaces: fewer tool calls, fewer Tokens, and complex tasks done efficiently. |
| **Harness for Building Agents** | With the PenguinHarness SDK, an agent builds complete agent applications for you, autonomously and from scratch. |
| **Harness for Recursive Self-Improvement** | With the RSI toolkits — the Default loop, OPRO, APE, ACE, AWM, SkillAdam, OpenSkill and TRACE — an agent evaluates and optimizes itself, improving recursively over time; see [Self-Improvement](/self-improvement). |

## Design tenets

These principles run through every component, and the design pages keep coming back to them:

- **A minimal toolset**: dedicated file tools (`read_file` / `edit_file` / `write_file`) handle precise reading and editing, and the shell (`exec_command`) is the general-purpose fallback for everything else. See [Tools & Approval](/tools).
- **Agents are editable data**: prompts, Skills and config are editable files on disk, not hardcoded constants. What you can see, an agent can improve. See the [Configuration Reference](/configuration).
- **Everything is observable**: every request, tool call and approval decision is appended to the [Trace](/sessions-and-traces), and a Session restores fully from it.
- **Errors converge into messages**: model and tool failures never throw. They become messages the model can react to. See [The Agent Loop](/agent-loop).
- **Streaming first**: text streams token by token, and tool calls and results appear live.
- **Models and agents are decoupled**: an agent never binds to a model; you pick one per Session. See [Models & Providers](/models).

## A note on naming

One message of the unified format is called an **AMSP record** in technical writing (AMSP is the stream it travels on), and marketing materials also call it Penguin Message. This documentation says AMSP record throughout.

## Learn how it works

To see how the pieces fit together, start the design pages at the [Architecture](/architecture) overview.
