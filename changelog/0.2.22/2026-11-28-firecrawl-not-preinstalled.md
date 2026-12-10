# Firecrawl Search is no longer preinstalled; the docs list the status of every built-in plugin

- **Date:** 2026-11-28
- **Type:** fix
- **Scope:** `server`, `cli`, `desktop`, `docs`, `ci`
- **PR:** [#1945](https://github.com/Prism-Shadow/penguin-harness/pull/1945)

[中文版](2026-11-28-firecrawl-not-preinstalled.zh.md)

A new Project's `default_agent` no longer gets the Firecrawl Search plugin (`use-firecrawl`); it is installed only when a person installs it from the plugin library. The plugin still ships with the product and installs offline. The docs' Plugins page gained a table of the plugins that ship with the product, saying which of them a new `default_agent` has; it also says that a `default_agent` created before 0.2.19 lacks Multimodal tools and can install it from the Plugins page.

## Details

- The server, CLI, desktop, landing and component gallery packages pinned `use-firecrawl` 0.2.20 (PenguinHarness Apps `v2026.11.28`), whose card says `preinstall: false`.
- Agents that already had Firecrawl Search kept it. It can be removed in the agent's settings, under Plugins.
- Multimodal tools stayed preinstalled on a new `default_agent`; the provisioning test reads its Skill off the new agent's files.
- The server's library suite checks the docs table against the shipped library in both languages, and a change to the Plugins page runs that suite in CI.
