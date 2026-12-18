# Audio input in the chat: a per-model audio switch, and clips saved to the Session scratchpad

- **Date:** 2026-12-11
- **Type:** feature
- **Scope:** `core`, `server`, `web`, `amsp`, `model-catalog`
- **PR:** [#2169](https://github.com/Prism-Shadow/penguin-harness/pull/2169)

[中文版](2026-12-11-audio-input.zh.md)

A model can now take audio from the chat input. Each model has an **Audio input** switch; with it on, WAV and MP3 clips attached or recorded in the composer are sent to the model as audio. With it off, audio files stay ordinary file attachments, as before.

## Models

- The model dialog gained an **Audio input** switch next to **Vision support** and **Fast mode**, on every model, presets included. When it is off, the agent receives audio as a file. A model with it on shows an **Audio** tag on its card and in the model picker.
- The Project config stores it as `audio = true`; only `true` is persisted.
- The catalog marks the chat rows that take audio with `supportsAudio`: GPT-6.3 Astra in OpenAI and OpenRouter, and supported Gemini chat models in Google, Penguin Go and OpenCode Go. Penguin Go now reports the same input and output modalities as the corresponding Gemini API models. New Projects and presets added through Penguin Go authorization or sync enable audio input for supported chat models. Existing rows keep their settings.
- New Gemini chat presets cap output at 64,000 tokens. When Penguin Go adds a preset on its standard endpoint, it keeps any lower limit the platform supplies.

## Composer

- The + menu now shows **Upload recording** directly below **Upload file**. While recording, the toolbar shows a cancel control and a level meter. Select the checkmark beside Send to finish or press Esc to cancel. A recording is a 16 kHz mono 16-bit WAV named `recording-<hhmmss>.wav` and stops by itself after 10 minutes. On a model whose audio input is off, the entry is disabled and reads "Audio input is off".
- On a model whose audio input is on, WAV and MP3 files up to 20MB from Upload file, drag-and-drop or paste stage as audio tiles (play button, name, format, size and length, remove), after the images and before the files. Clips can ride a goal's first message, like images.
- On a model whose audio input is off, audio files are file attachments, and a line above the tiles says so.
- In sent messages, file tiles for wav, mp3, m4a, aac, ogg, oga, flac and webm files have a play button. `GET /api/sessions/:id/scratchpad/<name>` serves those types inline with audio MIME types.

## Session and Trace

- The core Session writes each user audio clip to the Session scratchpad as `upload-<8hex>.wav|mp3` and appends an `[attached file: <path>]` line to the user text, on every model. On a model whose audio input is on, the `inline_data` record follows the text with `data` set to `penguin-file:<name>`; `GenerativeModel` reads and encodes the file when it builds the request.

## APIs

- Server API: task input gained `{ type: "audio"; dataUrl }` (base64 `data:audio/wav` or `data:audio/mpeg`; `audio/x-wav`, `audio/wave`, `audio/vnd.wave` and `audio/mp3` accepted as aliases; at most 20MB, else 413 `audio_too_large`; counted toward the per-message attachment total). The steer request gained `audio?: string[]`, and follow-up and steering recall responses gained `audio?: string[]`.
- Agent API: `runs` and session `tasks` input gained `{ type: "inline_data"; data; mime_type: "audio/wav" | "audio/mpeg" }`, base64, at most 20MB, with the same aliases. It is accepted on a model without audio input, where the clip is kept as a file only; a `penguin-file:` value is refused with 400. The run's input is recorded as texts, then images, then audio.
- On every Agent API read and stream frame, a user audio record kept by reference goes out with `data: ""`; the `[attached file: …]` line in the message text names the file.
