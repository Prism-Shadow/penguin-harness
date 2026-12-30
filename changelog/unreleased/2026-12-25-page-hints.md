# An Agent reads which parts of its page the kit already has

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `workbench`, `ui-rules`, `agent-development`

[中文版](2026-12-25-page-hints.zh.md)

When an Agent writes a page with the component kit and still makes a field, a button, a dialog or a table by hand, the server now names the place and the part to use instead. Opening the page doesn't wait for this, and it runs as it is.

## Details

- The hints are looked for after the load has been answered, on the compiler's thread, and kept beside the build. They stand in `pageHints` of the workbench and of `.build/status.json`: `null` while they are looked for, then a list, empty when there is nothing to say.
- At most ten lines, fields, selects and buttons first. Each has the file and line, the part and its page in the kit's guide.
- A place that is right as it is keeps quiet with `ui-allow hand-<kind>: <reason>` on the line above.
- `check.mjs` waits up to 20 seconds for the hints and prints them. When they take longer, or could not be looked for, a line in their place says so and how to ask again. They never make a check fail.
- Pages without the kit get none.
