# The rules on the Harness Map: defaults, versions, releases and docs

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `docs`, `library/session`
- **PR:** [#2361](https://github.com/Prism-Shadow/penguin-harness/pull/2361)

[中文版](2026-12-22-harness-map-rules.zh.md)

The Harness Map gained its rules region, in five groups.

- **Defaults to know** lists 21 defaults with real consequences: what each means for you, where to change it and the pull request it dates from. The eight that cost money, open access or lose data come first.
- **Version numbers** explains the versions in use and gives one rule for anything new.
- **Packaging and release** shows what a person does, what the pipeline does by itself, and what can go wrong.
- **Three kinds of docs** separates the docs for users and developers, for agents that change the code, and for the running Agent.
- **Design principles** says for each of the twelve which side to take when two good things disagree, and what goes against it. Four hold for every component and stand on the page.
- Every value is read from the code when the site is built. The approval mode a new Session starts with became the constant `DEFAULT_APPROVAL_MODE`, so the map can read it; its value is unchanged.
