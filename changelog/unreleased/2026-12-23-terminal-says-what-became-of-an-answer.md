# The terminal says what became of an answer to a question

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `cli`, `library/session`

[中文版](2026-12-23-terminal-says-what-became-of-an-answer.zh.md)

Two lines that the terminal prints around a request for approval were wrong.

- When a call was allowed in the Web App and PenguinHarness asked about it again because a path had come to lead elsewhere, the terminal said that the run had been stopped. It now says that the first question was answered elsewhere, and asks the new one.
- When no reply came to an answer, for example a 502 from a proxy, the terminal said that the answer had decided nothing, even if the call then ran. It now says that the server did not confirm the answer, so it may not have counted.
