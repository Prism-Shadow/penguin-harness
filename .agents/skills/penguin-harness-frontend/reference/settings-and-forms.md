# Settings and forms: a switch commits, a form saves, leaving asks

Read this before you add or change a control that stores something. How a form looks and what its
errors say is the kit's Forms pattern (`plugins/agent-development/skills/penguin-plugin/kit/flows/forms.md`);
this page says when a value is written.

Owner rule (2026-10-10), the same on every settings surface: the Settings pages, the Agent settings
tabs, project settings, the model and provider dialogs, plugin cards, messaging, company mode,
machines, workflows.

- **Instant controls commit on the gesture.** A `Switch`, a standalone `Checkbox`, swatches,
  pin/star marks, the shortcut recorder — and a `Segmented`, `RadioGroup` or `Select` that is the
  only control in its row. Render the new value at once,
  write only that value, settle on the server's answer; on failure roll back **and**
  `toastApiError(e)` (or the row's `error` line) — `useInstantSetting`
  (`packages/web/src/lib/instant-setting.ts`) does all three. The one exception is a personal preference that
  follows the account (`packages/web/src/lib/account-sync`: theme, language, background, notifications…): it is
  written to the browser's cache through `writeCached` and applies at once, and its server write
  is batched and retried in the background — a failed write is neither rolled back nor toasted.
  A consequential switch asks first through the `ConfirmDialog` of
  `library/setting/src/web/settings-kit.tsx` (the kit's `AlertDialog`) and shows the stored state
  until confirmed — and joins `packages/web/test/consequential-confirms.test.ts`. A switch that acts on a typed value acts on the *saved*
  value: while that value has unsaved edits (or is missing, where the switch means nothing
  without it), disable it with a status line that says what to save (`S.settings.saveProxyAddressFirst`,
  `S.messaging.saveBeforeEnable`). Instant controls are never part of a draft and never dirty.
- **Typed controls commit on Save.** `Input`, `Textarea`, passwords, numbers, URLs,
  key-value and lines editors, `TagInput`, table/list editors, prompt editors. Never on blur, never
  debounced, and never on Enter in a form of more than one field — Enter may submit a form whose
  only field it is (an API key's name, a rename), and that is still the Save. Build the form on `useFormDraft(loaded, { scope })` from `@prismshadow/penguin-kit`:
  bind `draft`/`patch`, compute `errors` from the draft, and render
  `<Button disabled={!dirty || busy}>{S.common.save}</Button>`
  plus Cancel (a dialog) or Reset (`S.common.reset` on a page; `disabled={!dirty}`, no confirm).
  Save never waits for validity (the kit's Forms pattern, owner's ruling 2026-12-14): pressing it sets a `submitted` flag, shows each error under its
  field (`FieldError` + `aria-invalid`) saying what to type, moves the caret to the first, and
  sends nothing; after that the errors follow the draft as it changes. A create dialog's submit
  is pressable from the start (an empty form is not "unchanged", it is incomplete). Mark the
  optional fields with `<FieldLabel optional>`; a required field carries no mark (no red "*").
  Send inside `form.save(async (draft) => …)` and return the stored value: what was typed while it
  ran stays, as an edit. After a failed one do nothing — the draft stays
  dirty and the error sits under its field. Save writes at once: no "save changes?" confirm before
  an ordinary Save; a `ConfirmDialog` precedes a save only when it overwrites or destroys something
  else (a file on disk, an imported snapshot, restoring defaults, a delete, a price change that
  clears a promotion). A select, segmented control or radio inside such a form is a field of the
  form. A create-or-edit dialog of one record (an MCP server, a key, a schedule, a model, a
  provider group, a messaging binding, a machine, a user, an Agent) is one form, its switches
  included; so is a table whose rows are added in the draft (command-policy rules, plugin tables).
- **Leaving a dirty form asks, once, through one card.** `useFormDraft` registers the form while
  it is dirty; the app's `NavigationGuard` (a `useBlocker` on the data router) catches every route
  change, `?tab=` switches, sidebar links and browser back/forward included; a dialog passes
  `useGuardedClose(onClose, form.scope, { locked: busy })` as its `onClose` **and** to its Cancel
  button, which covers Esc, the ×, the scrim and Cancel — and while its save is in flight
  (`locked`) none of them does anything, since a close then would "discard" what the request is
  about to store. A dialog whose pages save on their own (Project settings) cannot see those
  saves: each page registers its Save in flight with
  `useSaving(busy, scope)` on the dialog's scope (a switch's write holds nothing), and that holds
  the close and the dialog's rail or tab switch alike. Any other state switch that would replace a
  form (a rail, a local tab strip, a machine picker, a document switch) goes through
  `guardLeave(action, scope)`, which does nothing while a save is registered in `scope`; a route
  change and a page unload are never held. The card is `UnsavedPrompt`
  (`packages/web/src/lib/unsaved/unsaved-prompt.tsx`): 「放弃未保存的修改？」, 「放弃修改」,
  「继续编辑」. Never render a second discard dialog,
  never offer "save and leave", never ask when the form is clean, and never make a switch count
  as dirty. Mount a dialog's form only while the dialog is open — a closed dialog that keeps a
  dirty draft keeps the router asking about a form nobody can see. `beforeunload` is the host's
  job (the browser's own words); the desktop shell answers `will-prevent-unload` with a native
  box.

Checklist for a new settings surface:

1. Sort every control: instant or typed. A switch beside typed fields is still instant (write
   it alone, take the response; the typed draft stays) unless the dialog creates or edits one
   record.
2. Typed → `useFormDraft` with the surface's `scope` (one shared scope per dialog or rail, none
   for a record dialog, which gets its own); Save waits for a change, never for
   validity; Reset or Cancel;
   errors under their fields; the request runs inside `form.save`.
3. Dialog → `useGuardedClose` on `onClose` and Cancel, `locked` while its save is in flight; a
   page inside a dialog it shares a scope with → `useSaving(busy, scope)` around its Save, which
   holds the dialog's close and its rail or tab switch.
   Page tabs in `?tab=` need nothing more. Non-router switches → `guardLeave`. A dialog whose
   success hands off to a navigation (open the new record, switch Project, re-read the session)
   calls `discardUnsaved(form.scope)` once the write lands: its form is still mounted and dirty
   when the caller navigates, and the router would hold that navigation behind the prompt.
4. Nothing to register: `packages/web/test/form-commit-guard.test.ts` derives `FORM_MODULES` by scanning the
   web modules that call `useFormDraft` / `useUnsavedChanges` / `useGuardedClose`. It fails on an
   `onBlur` save, a Save form that does not register, a `Dialog` in a form module whose close is not
   the guarded one, and a Save form in the Settings or Project settings scope without
   `useSaving`. A module that closes a dialog without the guard needs an `EXCUSED_DIALOGS` entry
   with its reason.
5. Scenarios (a `@vitest-environment jsdom` suite on `packages/web/test/helpers/dom.ts`): asks on
   each leave path when dirty, not when clean; Save held while clean, and pressed while invalid it
   shows the errors and sends nothing; a failed save stays dirty;
   the switch beside the form writes alone and rolls back with a toast.
6. Strings in both languages.

## The Settings pages

A page under `/settings/…` is the shape `packages/kit/DESIGN.md` gives a settings page (Density and
spacing): a `SettingsHero`, then `InsetGroup` cards of rows. The rows are
`library/setting/src/web/settings-kit.tsx`'s: `SettingsSwitchRow`, `SettingsSelectRow`,
`SettingsLinkRow` for a sub-page or a dialog, and `SettingsRow` for any other control. Each takes an
`icon` (from `kubai-icons-react/line`), a `label`, a `description` (what the setting means, one line under its name) and a `status`
(its current condition). Pick the group the setting belongs to by its purpose, and look at the rows
beside it before you write yours.
