/**
 * The Vault tab's "Add" dialog (vault-tab.tsx): one key and its value, written with the rest of
 * the vault kept as it is. A record dialog under the settings commit model — the dialog is one
 * form. Add is always pressable (the kit's Forms pattern): pressing it checks the key's naming
 * rule and that a value is typed, says what is wrong under each field and puts the caret in the
 * first; after that the fields are rechecked as they change. Closing it
 * with anything typed (Cancel, Esc, the ×, a press outside) asks before the typing is thrown
 * away. It has two fields, so Enter submits nothing: Add is the only way to write. The form is
 * mounted only while the dialog is open, so every opening starts empty.
 *
 * Adding a key that is already configured replaces its value, which cannot be undone, so it asks
 * first; Cancel there returns to the form. A rejection from the server lands under the key, and
 * the dialog stays open with what was typed.
 */
import { useId, useState, type ReactNode } from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  PasswordInput,
  Spinner,
} from "@prismshadow/penguin-kit";
import { FailureText, useFormDraft, useGuardedClose, type Failure } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";
import { ConfirmDialog } from "./kit-parts";

/** Vault key naming rule (consistent with core/server): shell environment variable name. */
export const VAULT_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

interface VaultEntryDraft {
  key: string;
  value: string;
}

const EMPTY: VaultEntryDraft = { key: "", value: "" };

/** What Add sends: the key trimmed, the value exactly as typed. */
const normalizeEntry = (draft: VaultEntryDraft): VaultEntryDraft => ({
  key: draft.key.trim(),
  value: draft.value,
});

export interface VaultAddDialogProps {
  open: boolean;
  /** The keys already configured: adding one of them overwrites its value, after a question. */
  existingKeys: readonly string[];
  /** Writes the entry; resolves with null when stored, else with why not (its report, for a failure). */
  onAdd: (key: string, value: string) => Promise<Failure | null>;
  onClose: () => void;
}

export function VaultAddDialog(props: VaultAddDialogProps) {
  return props.open ? <VaultAddForm {...props} /> : null;
}

function VaultAddForm({ existingKeys, onAdd, onClose }: VaultAddDialogProps) {
  const form = useFormDraft(EMPTY, { normalize: normalizeEntry });
  /** What the server refused, under the key. Cleared by the next keystroke. */
  const [refused, setRefused] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });
  const keyId = useId();
  const valueId = useId();
  /** The configured key the user is being asked to overwrite. */
  const [overwriting, setOverwriting] = useState<string | null>(null);

  const key = form.draft.key.trim();
  const valid = VAULT_KEY_PATTERN.test(key) && form.draft.value !== "";
  // Checked on Add; after the first press, as the fields change.
  const [submitted, setSubmitted] = useState(false);

  const edit = (patch: Partial<VaultEntryDraft>) => {
    form.patch(patch);
    setRefused(null);
  };

  const write = async () => {
    setOverwriting(null);
    setBusy(true);
    try {
      const refusal = await onAdd(key, form.draft.value);
      if (refusal === null) onClose();
      else setRefused(<FailureText failure={refusal} />);
    } finally {
      setBusy(false);
    }
  };

  const submit = () => {
    if (busy) return;
    setSubmitted(true);
    if (!valid) {
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLElement>('[data-slot="dialog-content"] [aria-invalid="true"]')
          ?.focus(),
      );
      return;
    }
    // An already-configured key is overwritten, which cannot be undone: ask first.
    if (existingKeys.includes(key)) setOverwriting(key);
    else void write();
  };

  const keyCheck = !submitted
    ? undefined
    : key === ""
      ? S.vault.keyRequired
      : !VAULT_KEY_PATTERN.test(key)
        ? S.vault.keyInvalid
        : undefined;
  const keyError = refused ?? keyCheck;
  const keyInvalid = keyError !== undefined && keyError !== null;
  const valueError = submitted && form.draft.value === "" ? S.vault.valueRequired : undefined;

  return (
    <>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) requestClose();
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{S.vault.addTitle}</DialogTitle>
          </DialogHeader>
          <FieldGroup className="gap-4">
            <Field data-invalid={keyInvalid || undefined}>
              <FieldLabel htmlFor={keyId}>{S.vault.key}</FieldLabel>
              <Input
                id={keyId}
                required
                aria-invalid={keyInvalid || undefined}
                aria-describedby={`${keyId}-under`}
                value={form.draft.key}
                onChange={(e) => edit({ key: e.target.value })}
                className="font-mono"
                placeholder="OPENAI_API_KEY"
                autoComplete="off"
              />
              {keyInvalid ? (
                <FieldError id={`${keyId}-under`}>{keyError}</FieldError>
              ) : (
                <FieldDescription id={`${keyId}-under`}>{S.vault.keyHint}</FieldDescription>
              )}
            </Field>
            <Field data-invalid={valueError !== undefined || undefined}>
              <FieldLabel htmlFor={valueId}>{S.vault.value}</FieldLabel>
              <PasswordInput
                id={valueId}
                required
                aria-invalid={valueError !== undefined || undefined}
                value={form.draft.value}
                onChange={(e) => edit({ value: e.target.value })}
                className="font-mono"
                autoComplete="off"
              />
              {valueError !== undefined && <FieldError>{valueError}</FieldError>}
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button variant="outline" onClick={requestClose}>
              {S.common.cancel}
            </Button>
            <Button disabled={busy} onClick={submit}>
              {busy && <Spinner />}
              {S.vault.add}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Overwrite confirmation: the add dialog stays underneath, so Cancel returns to the form. */}
      <ConfirmDialog
        open={overwriting !== null}
        title={S.vault.overwriteTitle}
        tone="primary"
        confirmLabel={S.common.save}
        busy={busy}
        onClose={() => setOverwriting(null)}
        onConfirm={() => void write()}
      >
        {overwriting !== null ? S.vault.overwriteConfirm(overwriting) : ""}
      </ConfirmDialog>
    </>
  );
}
