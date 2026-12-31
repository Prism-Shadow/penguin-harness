# Offer a plugin to an Agent that lacks it

- **Date:** 2026-12-30
- **Type:** feat
- **Scope:** `library/session`, `library/plugin`, `library/setting`, `packages/web-plugin`, `packages/web`, `packages/server`
- **PR:** [#2610](https://github.com/Prism-Shadow/penguin-harness/pull/2610)

[中文版](2026-12-30-plugin-offers.zh.md)

- **Above the message box.** A plugin can fill the new slot `ChatModule.pluginOffers`. The chat then offers it to an Agent made before the Project got the plugin, and to an Agent that has the Skill the plugin replaces. The line says what changes and which Skill is added or replaced. **Add** or **Replace** changes this Agent only; **Not now** closes the offer for good. Nothing is written before the click.
- **Replacing a Skill is one step.** The old Skill is saved as a zip in the Agent's `snapshots/` folder, the plugin is installed, and only then is the old Skill removed. If the installation is refused, the old Skill stays. A Skill the user has edited is named as such in the offer, and the message afterwards says where the zip is. The import on the Skills tab takes it back.
- **API.** `POST …/agents/:agentId/plugins` takes `replaces` and answers `replaced`; `GET …/agents/:agentId/plugins` answers `newerPlugins`; `GET …/skills/:name/digest` tells an edited Skill from a released one.
