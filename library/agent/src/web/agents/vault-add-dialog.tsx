/**
 * The Vault tab's "Add" dialog (vault-tab.tsx): one key and its value, written with the rest of
 * the vault kept as it is. A record dialog under the settings commit model — the dialog is one
 * form, Add is live only once the key keeps the naming rule and a value is typed, and closing it
 * with anything typed (Cancel, Esc, the ×, a press outside) asks before the typing is thrown
 * away. It has two fields, so Enter submits nothing: Add is the only way to write. The form is
 * mounted only while the dialog is open, so every opening starts empty.
 *
 * Adding a key that is already configured replaces its value, which cannot be undone, so it asks
 * first; Cancel there returns to the form. A rejection from the server lands under the key, and
 * the dialog stays open with what was typed.
 */
import { useState, type ReactNode } from "react";
import { FailureText, type Failure } from "@prismshadow/penguin-ui";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  PasswordInput,
  useFormDraft,
  useGuardedClose,
} from "@prismshadow/penguin-ui/primitives";
import { S } from "@prismshadow/penguin-web/internal";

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
  /** The configured key the user is being asked to overwrite. */
  const [overwriting, setOverwriting] = useState<string | null>(null);

  const key = form.draft.key.trim();
  const keyBroken = key !== "" && !VAULT_KEY_PATTERN.test(key);
  const valid = VAULT_KEY_PATTERN.test(key) && form.draft.value !== "";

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
    if (!form.dirty || !valid || busy) return;
    // An already-configured key is overwritten, which cannot be undone: ask first.
    if (existingKeys.includes(key)) setOverwriting(key);
    else void write();
  };

  return (
    <>
      <Dialog open onClose={requestClose}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{S.vault.addTitle}</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <div className="space-y-3">
              <Input
                size="sm"
                label={S.vault.key}
                required
                hint={S.vault.keyHint}
                error={refused ?? (keyBroken ? S.vault.keyInvalid : undefined)}
                value={form.draft.key}
                onChange={(e) => edit({ key: e.target.value })}
                className="font-mono"
                placeholder="OPENAI_API_KEY"
                autoComplete="off"
              />
              <PasswordInput
                size="sm"
                label={S.vault.value}
                required
                value={form.draft.value}
                onChange={(e) => edit({ value: e.target.value })}
                className="font-mono"
                autoComplete="off"
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button size="sm" onClick={requestClose}>
              {S.common.cancel}
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={!form.dirty || !valid || busy}
              onClick={submit}
            >
              {S.vault.add}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Overwrite confirmation: the add dialog stays underneath, so Cancel returns to the form. */}
      <AlertDialog open={overwriting !== null} onClose={() => setOverwriting(null)}>
        <AlertDialogContent title={S.vault.overwriteTitle} tone="primary">
          <AlertDialogBody>
            <p className="text-sm text-gray-600 dark:text-gray-300">
              {overwriting !== null ? S.vault.overwriteConfirm(overwriting) : ""}
            </p>
          </AlertDialogBody>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy} onClick={() => setOverwriting(null)}>
              {S.common.cancel}
            </AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={() => void write()}>
              {S.common.save}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
