# Every built-in plugin has a guide for the Agent, and a setup Skill for contributors

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `plugins`, `library/toolchain`, `skills`, `ci`
- **PR:** [#2362](https://github.com/Prism-Shadow/penguin-harness/pull/2362)

[中文版](2026-12-22-plugin-guides-setup-skill.zh.md)

The built-in plugins gained a hand-written guide that tells the running Agent when to use the plugin, how, its limits and how to extend it. Contributors and their coding agents gained a Skill that goes from a clone to a running, tested checkout.

## Plugin guides

- 22 plugins gained `docs/guide.md`. The server copies the guide of every active plugin to `<data root>/docs/reference/plugins/<name>/` with the pages `penguin-kit docs` generates, whose `index.md` now links the guide first. A guide points to the plugin's Skills instead of repeating them.
- The `penguin-plugin` Skill now tells the Agent where these docs are. An Agent that already has the Skill gets the sentence when the Skill is updated.
- `agent-state-gix` and `agent-state-gitcl` now ship and register their `docs/` folder; before, neither had any documentation at run time.
- `penguin-kit docs` keeps a package's `docs/guide.md`, links it, and says so when a package has none.
- `scripts/check-plugin-docs.mjs` runs in CI and names each plugin whose guide is missing, incomplete or not shipped. Computer Use is listed as waiting.

## Setup Skill

- `.agents/skills/penguin-harness-setup` covers the prerequisites on Linux, macOS and Windows, installing, building, a throwaway run with a check that it answers, and the first tests.
- The other contributor Skills and `CONTRIBUTING.md` link to it for setup.
