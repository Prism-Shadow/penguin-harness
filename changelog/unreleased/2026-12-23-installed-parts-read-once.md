# An Agent's Skills and plugins are read from disk only when they changed

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `server`

[中文版](2026-12-23-installed-parts-read-once.zh.md)

Every conversation that opened had the server read all of its Agent's installed Skills, hook packages and workbenches again, one file after the other. On a busy machine that took 13 to 19 seconds, and the messages and the Agent's settings waited behind it. The server now looks whether a package's files changed, and reads only those that did.

## Details

- An installed, updated or removed package and a file edited by hand show with the next question, as before.
- A package that could not be read for a moment, for example while the server was short of file handles, is read again with the next question.
- Questions for one Agent that come while the same files are being checked share one further check, begun after they were asked.
- The files are read a few milliseconds at a time, with other requests answered in between. The MCP servers in an Agent's settings file are parsed again only when that file changed.
- A pipe or device named like a Skill's, hook package's or workbench's file counts as not there.
- A model context that opens reads its Skills and hook packages the same way.
