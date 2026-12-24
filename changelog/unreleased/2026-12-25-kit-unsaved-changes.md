# The new library has form drafts and the question before edits are lost

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `kit`, `web`

[中文版](2026-12-25-kit-unsaved-changes.zh.md)

`useFormDraft`, `useGuardedClose`, `useSaving` and `UnsavedChangesPrompt` are in `@prismshadow/penguin-kit`, so a new form needs nothing of the old library, and a page made by an agent can ask before typed text is lost.

## Details

- `Button` takes `unchanged` for Save and Reset: off until the form has an edit, also beside a `disabled` of its own.
- In the app, forms of both libraries share one registry until the last one has changed over (`packages/web/src/lib/unsaved/join-forms.ts`). A dialog that holds both kinds asks once.
- That file is the only place that may take `markUnsaved`, `clearUnsaved`, `markSaving`, `clearSaving` and `isSaving` from the old library, so its limits have these five names now.
