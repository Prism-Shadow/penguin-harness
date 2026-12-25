# Backward compatibility

- **Date:** 2026-12-16
- **Type:** process
- **Scope:** `library/model`
- **PR:** [#2271](https://github.com/Prism-Shadow/penguin-harness/pull/2271)

[中文版](2026-12-16-backward-compatibility.zh.md)

The [OpenRouter catalog update](2026-12-16-openrouter-retire-context.md) stops offering five rows that existing Projects may still carry: `qwen/qwen3.8-max`, `stepfun/step-5-preview`, `tencent/hy4-preview`, `tencent/hy3` and `xiaomi/mimo-v2.5`, all in the OpenRouter group. OpenRouter's models API no longer lists them.

## What deleting them would have broken

A preset row's display name is not written to the Project file; it is read from the catalog. Deleting the five entries would have shown the raw model id, such as `qwen/qwen3.8-max`, where a Project showed its name. Nothing else depends on them: the Project file stores their prices, context window and client, and none has an off-peak schedule.

## What was done

The five rows stay in the catalog marked `retired`. A retired row is not a preset: a new Project never gets it, **Add new models** never adds it, and **Restore defaults** removes it. Lookups still find it, so a Project that carries one keeps its name and vision flag. Nothing on disk changed.

## What users need to do

Nothing. A Project can keep these rows for as long as OpenRouter accepts the ids, or delete them and pick a current model. `stepfun/step-5` is the successor of `stepfun/step-5-preview`.

## When it can be removed

Each row comes out at the catalog refresh that finds OpenRouter rejecting its id, per `ModelCatalogEntry.retired`. The refresh that removes it decides, and its release note says that Projects still carrying the row will show its id instead of its name.
