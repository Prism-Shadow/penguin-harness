# Agents search the web for lookups and keep the browser for sites they are asked to operate

- **Date:** 2026-11-28
- **Type:** fix
- **Scope:** `multimodal-tools`, `browser-automation`, `docs`
- **PR:** [#1946](https://github.com/Prism-Shadow/penguin-harness/pull/1946)

[中文版](2026-11-28-skill-routing-web-search.zh.md)

Rewrote the descriptions of the `multimodal-tools` and `browser-automation` Skills, the lines an
agent reads in its Skills list when it picks a Skill. A question whose answer depends on the web now
goes to web search and page fetch, and the browser is kept for sites the user asks the agent to
operate.

## Details

- `multimodal-tools` (Skill version `2026.11.28.1`): the description opens with web search and page
  reading, names `penguin tools search` and `penguin tools fetch`, and tells the agent to use them
  before answering from memory whenever the answer depends on the web: anything recent or past its
  training data, a fact to check, sources to find, options to compare, or a URL the user gave. The
  other tools follow in one sentence. The Skill gained a "Look something up on the web" section:
  search, read the one to three best results, then answer with the URLs behind each claim.
- `browser-automation` (Skill version `2026.11.28.1`): the description says to use the browser only
  when the user asks for it or for actions on a site (signing in and clicking through, filling in a
  form, downloading from their account, scraping pages that need a session, driving their Chrome or
  the built-in browser), or when the task needs their signed-in session. Looking things up,
  research and reading a public page go to web search and page fetch.
- Docs: the built-in library table on the Skills page lists `multimodal-tools`, and its
  `browser-automation` row says when agents use the browser.
- A new agent installs the new descriptions. An existing agent keeps its installed copies, and the
  Plugins page shows **Update available** for both plugins until the user updates them.
