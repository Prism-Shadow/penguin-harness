# Backward compatibility

- **Date:** 2026-12-23
- **Type:** feat
- **Scope:** `web`, `server`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[中文版](2026-12-23-backward-compatibility.zh.md)

## Agents made before Floe

- **What is old:** an agent made before its Project had Floe has no `floe` skill, so it does not write Floe blocks. It keeps working as it did.
- **What is offered, and to whom:** its chat offers to add Floe, to every member of the Project who opens it. Only agents on a server that has this version are offered it.
- **What changes without a click:** nothing in the agent. **Add** installs the plugin on that agent. **Not now** adds an entry to `noticesDismissed` in the account's preferences.
- **Does the user need to act:** no. An agent whose offer is turned down stays as it is, and the Plugins page installs Floe at any time.
- **When it can go:** proposed for the next major version (1.0), together with the one-time listing of preinstalled modules it reads its date from. Whoever prepares 1.0 removes Floe's contribution to `ChatModule.pluginOffers`; the slot stays if another plugin uses it.
