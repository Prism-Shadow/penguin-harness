# The home page answers three questions under a shorter hero line

- **Date:** 2026-12-08
- **Type:** feature
- **Scope:** `landing`
- **PR:** [#1951](https://github.com/Prism-Shadow/penguin-harness/pull/1951)

[中文版](2026-12-08-landing-harness-os-story.zh.md)

The hero gets one short line with a cost claim. After it, the page answers three questions in order, each with a section drawn from the new promotional film or the existing App Center. The other sections stay as they were.

## Details

- The hero's line reads "The unified self-evolving foundation for agent apps, dozens of times cheaper." It is plain text; the benchmark section below measures cost at 1/35 to 1/70 of OpenAI Codex and Claude Code.
- The hero's catalogue counts the RSI algorithms as 20+, in line with the "dozens of" algorithms the RSI section names.
- Each of the three sections opens with the visitor's question above a short answer, at most two supporting lines and one diagram:
  - "Too many agent apps to keep track of?" A new Harness OS section answers it. Standalone Harnesses each stop on their own failure (a rate limit, an exhausted Token quota, a full CPU, a port conflict). The Harness OS scheduler, by contrast, sets what a classic OS schedules (CPU, memory) against what a Harness OS schedules (model Tokens, Agent Memory). It runs coding and operations agents from one priority queue under a daily Token cap, and keeps one memory that every app shares.
  - "Agent not good enough yet?" A new RSI section answers it. Six apps' scores climb together; every app connects to PenguinHarness, and PenguinHarness connects to the ten RSI toolkits. Its copy names dozens of built-in RSI algorithms, started with one sentence for under US$2, in the spirit of LlamaFactory.
  - "Want an agent app of your own?" The App Center answers it, moved here from the top of the page: apps generated from one sentence, changed live through hot reload, and shared on the app market.
- The sections after the three questions are titled as technical points: "A built-in multi-agent self-evolution workbench", "An extremely lightweight agent architecture", "Every agent component, integrated", "Dozens of times cheaper", "Already in production at real companies", "Install the desktop app in one step" and "Join the community and explore the future of self-evolution". The App Center's answer reads "Describe an agent app in a sentence, with hot reload".
- The browser tab and share title read "PenguinHarness - Self-Evolving Harness OS for RSI" in both languages.
- Both new diagrams replay only while they are in view, and show their finished state under reduced motion. Their layouts follow the page width down to a phone.
