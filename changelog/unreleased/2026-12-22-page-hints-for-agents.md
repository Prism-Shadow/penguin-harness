# An Agent that writes an app is told what is wrong in its pages

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `workbench`, `cli`, `ui-rules`, `plugins`

[中文版](2026-12-22-page-hints-for-agents.zh.md)

After every save, the server reads a workbench's pages with the UI rules and writes what it finds where the Agent already looks: among `hints` in `.build/status.json`. Each line names the file, the line, what is wrong for the person at the screen and what to write instead. `penguin plugin build` prints the same lines for the workbenches of a package. The first rule an Agent hears of is the one about text and a background whose theme colours do not belong together, such as a button whose label is gone under the pointer.

## Details

- The worst fault comes first, the same fault in many places is one line with a count, and all lines together stay under 1,800 characters. A page without that fault says nothing.
- Pages load as fast as before: the scan starts after a load is answered and no other load runs, shares the thread as it goes, and is left out when nothing under `ui/` changed. Until it is done, the status file says so under `pending`.
- The hints fail nothing: not a load, not a build, not the Skill's check. `WorkbenchInfo` carries them as `pageHints`, apart from the load's own `hints`, which the app shows to people.
- What is meant to be as it is gets a comment on the line above, with a reason (`ui-allow <rule>: <reason>`), and the hint does not come back. The `penguin-plugin` Skill and each workbench's `.harness/README.md` say how.
- One table, `library/ui-rules/src/rules/switches.ts`, says which rules an Agent hears of. A rule starts as `report`, for people only, until its answers have been applied to real apps and looked at; `on` tells it, `off` stops it. Of the colour rules, tried on three apps in four themes, one is told; the other two took the look from apps that had one of their own and stay with people.
