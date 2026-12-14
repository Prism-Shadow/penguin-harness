# A deep-research Skill in the multimodal tools plugin

- **Date:** 2026-11-28
- **Type:** feature
- **Scope:** `plugins`, `skills`, `docs`
- **PR:** [#1949](https://github.com/Prism-Shadow/penguin-harness/pull/1949)

[中文版](2026-11-28-skill-deep-research.zh.md)

Added the `deep-research` Skill to the `multimodal-tools` plugin. An agent asked to research a
question, compare options with sources or write a report plans sub-questions, searches with
`penguin tools search`, reads primary sources with `penguin tools fetch`, hands independent
sub-questions to background subagents, and saves a Markdown report with numbered sources in the
Workspace, with a short answer in the chat. A quick lookup stays with the `multimodal-tools`
Skill.

## Details

- The Skill sizes the work first (a brief, a standard report or a deep dive) and asks a question
  only when the scope is unclear; otherwise it states its assumptions and goes on.
- It searches several ways per sub-question, in the languages the sources are written in, saves
  each fetched page to the Session scratchpad and reads only the part it needs, and keeps a source
  log under `research/<slug>/` so that no URL is fetched twice.
- Each subagent gets a complete brief, writes its findings to a file in the Workspace and replies
  briefly; the lead checks key numbers against a second source, searches for evidence against
  each conclusion, and marks what stays unknown.
- The report states its date, scope and assumptions, cites every factual claim inline, gives
  numbers with their units and dates, keeps inference apart from evidence, and lists its sources
  by number. The Skill never uses the agent browser for research.
- The plugin card's descriptions and the built-in library table on the Skills docs page now list
  the Skill.
