# Reference images for image and video generation

- **Date:** 2026-12-11
- **Type:** feature
- **Scope:** `plugins/multimodal-tools`, `library/model`
- **PR:** [#2161](https://github.com/Prism-Shadow/penguin-harness/pull/2161)

[中文版](2026-12-11-image-generation-references.zh.md)

An Agent, or a person in Image Studio, can ask for a new image based on existing ones; an Agent can also base a video on them.

- **`penguin tools t2i`** takes up to 8 reference images: `--ref <file>` (sent by the terminal like `--image`) and `--ref-url <http(s) URL>`, both repeatable. They go in the image request after the prompt, files first, each in the order given, and MMSP 0.6.0 carries them to each provider's own field. Their Tokens are recorded as image input and priced at the model's image input price.
- **`penguin tools t2v`** takes the same `--ref` and `--ref-url`, with the same limit and checks; on Gemini Omni the images go in the video request's message after the prompt.
- **Checks before sending.** A file must be a PNG, JPEG, GIF or WebP by its bytes and at most 20 MiB; a ninth reference, or an address that is not http(s) or carries credentials, is refused. A model whose row is marked without image input refuses references with `references_unsupported` and a message saying what to do (generate without them, turn image input on for the model, or bind one that reads images); the same model still generates from a prompt alone.
- **HTTP.** `POST …/multimodal-tools/t2i/run` and `…/t2v/run` take `references: [{ data, mimeType } | { url }]`.
- **Image Studio.** The brief form has a **Reference images** row: up to 8 images, shown as thumbnails with a remove button, unavailable when the bound image model does not take images. The studio keeps them with the brief in its data folder, tells the Agent to pass each with `--ref`, and brings them back when the brief is reopened from History.
- **Skill.** The `multimodal-tools` Skill shows the option for images and video and tells the Agent to pass the path an `[attached image: <path>]` line names when the person sent the image.
- **Built-in catalog.** OpenRouter's Nano Banana 3 and 2.1 and Seedream 5.0 Flash, and OpenAI's GPT Image 2.5 Flare, are marked as reading images, as MMSP lists them. Existing Projects get the change once, together with Seedream 5.5's: see [Backward compatibility](2026-12-11-backward-compatibility.md).
