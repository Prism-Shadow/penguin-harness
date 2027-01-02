# Detect leaves vision support alone when an error only names a vision model

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `project`
- **PR:** [#2457](https://github.com/Prism-Shadow/penguin-harness/pull/2457)

[中文版](2026-12-23-vision-detect-model-names.zh.md)

Stopped **Detect** beside Vision support from switching vision off after an error that only quoted a name containing `vision` or `multimodal`.

## Details

- Read `vision`, `multimodal` and `modality` as a refusal only in a sentence that refuses them, such as `This model does not support vision`. A retired model, an unknown model or a rate limit on a model such as `llama-3.2-90b-vision-preview` used to be reported as a model without vision support.
- Reported a key the provider rejected as a failed check whatever its message said.
