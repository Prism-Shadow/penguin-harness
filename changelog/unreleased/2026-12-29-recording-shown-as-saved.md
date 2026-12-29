# A sent recording shows its saved file at once

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `core`, `session`, `platform`

[中文版](2026-12-29-recording-shown-as-saved.zh.md)

A recording is now saved to the Session's scratchpad before its run starts. Every page shows the message with the saved file from the first moment, as it will be in the Trace, and the recording's bytes are no longer sent to the pages.

## Details

- `Session.saveAudioInput` in `@prismshadow/penguin-core` saves the clips of an input. `run` saves nothing twice when it gets the result.
