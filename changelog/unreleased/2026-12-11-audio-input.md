# Record and attach audio in chat

- **Date:** 2026-12-11
- **Type:** feature
- **Scope:** `core`, `server`, `web`, `amsp`, `model-catalog`
- **PR:** [#2169](https://github.com/Prism-Shadow/penguin-harness/pull/2169)

[中文版](2026-12-11-audio-input.zh.md)

The composer can record audio and attach WAV and MP3 clips. Models with audio input receive the clips directly. Other models receive file attachments.

## Models

- When adding a model, set vision and audio input separately or check each with a sample. Each check may incur a charge. Saved models show read-only capability badges. Without an explicit setting, chat audio support follows the endpoint, protocol and model ID.
- Gemini models on the Penguin Go endpoint use the input and output modalities of the corresponding Gemini API models.
- New agents default to 32,000 output tokens per request. Upgrading the app preserves saved agent budgets.
- New Gemini chat presets cap output at 64,000 tokens. When Penguin Go adds a preset on its standard endpoint, it keeps any lower limit the platform supplies.

## Composer

- The + menu now shows **Upload recording** directly below **Upload file**. While recording, the toolbar shows a cancel control and a level meter. Select the checkmark beside Send to finish or press Esc to cancel. A recording is a 16 kHz mono 16-bit WAV named `recording-<hhmmss>.wav` and stops by itself after 10 minutes. On a model without audio input, the entry is disabled and reads "Audio not supported".
- On a model with audio input, WAV and MP3 files up to 20MB from Upload file, drag-and-drop or paste stage as audio tiles (play button, name, format, size and length, remove), after the images and before the files. Clips can ride a goal's first message, like images.
- On a model without audio input, audio files are file attachments, and a line above the tiles says so.
- In sent messages, file tiles for wav, mp3, m4a, aac, ogg, oga, flac and webm files have a play button. `GET /api/sessions/:id/scratchpad/<name>` serves those types inline with audio MIME types.

## Session and Trace

- The core Session writes each user audio clip to the Session scratchpad as `upload-<8hex>.wav|mp3` and appends an `[attached file: <path>]` line to the user text, on every model. On a model with audio input, the `inline_data` record follows the text with `data` set to `penguin-file:<name>`; `GenerativeModel` reads and encodes the file when it builds the request.

## APIs

- Server API: task input gained `{ type: "audio"; dataUrl }` (base64 `data:audio/wav` or `data:audio/mpeg`; `audio/x-wav`, `audio/wave`, `audio/vnd.wave` and `audio/mp3` accepted as aliases; at most 20MB, else 413 `audio_too_large`; counted toward the per-message attachment total). The steer request gained `audio?: string[]`, and follow-up and steering recall responses gained `audio?: string[]`.
- Agent API: `runs` and session `tasks` input gained `{ type: "inline_data"; data; mime_type: "audio/wav" | "audio/mpeg" }`, base64, at most 20MB, with the same aliases. It is accepted on a model without audio input, where the clip is kept as a file only; a `penguin-file:` value is refused with 400. The run's input is recorded as texts, then images, then audio.
- On every Agent API read and stream frame, a user audio record kept by reference goes out with `data: ""`; the `[attached file: …]` line in the message text names the file.
