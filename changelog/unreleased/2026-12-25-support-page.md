# The Support workbench opens with a question box and shows each question as a conversation

- **Date:** 2026-12-25
- **Type:** feat
- **Scope:** `plugins/penguin-support`

[中文版](2026-12-25-support-page.zh.md)

- With no question yet, the Support workbench is one box to ask in, with three example questions that fill it. Search and the status filter come with the fifth question.
- A question opens as a conversation in the page instead of a dialog over the list. The way back and “Mark resolved” stand on the window's top row, and a reload stays on it.
- A row in the list says what is different about that question: a new answer, how long the research will take, or why there is no answer. Resolved questions have a group of their own.
- An answer is marked as new until you open it, so you can leave while the research goes on.
- An answer lists its sources under it, each by its file and lines or its page.
- Stop acts at once; “Ask again” stands where the answer would have been.
- The page follows the app's language. Its own language menu is gone.
- The plugin library and the docs describe Support by what you do with it: you ask about PenguinHarness and get answers that name their sources.
