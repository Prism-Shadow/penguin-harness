/**
 * Change password dialog: validates the old password and that
 * the two new-password entries match; refreshes /api/me on success. The initial-password
 * notice banner disappears once passwordIsInitial clears. Shared by the sidebar user menu and the notice banner.
 *
 * A typed form under the settings commit model. Save is always pressable (the kit's Forms
 * pattern): pressing it checks that every field it needs is filled and that the two new entries
 * match, says what is wrong under each field and puts the caret in the first; after that the
 * fields are rechecked as they change. Closing the dialog — Cancel, Esc, the × or a press outside it — with
 * anything typed asks before the typing is thrown away. The form is mounted only while the
 * dialog is open, so every opening starts empty.
 */
import { useId, useState, type ReactNode } from "react";
import {
  DialogPresence,
  type DialogPresenceProps,
} from "@prismshadow/penguin-library-workspace/web/dialog-presence";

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
  PasswordInput,
  Spinner,
} from "@prismshadow/penguin-kit";
import { discardUnsaved, useFormDraft, useGuardedClose } from "@prismshadow/penguin-ui";
import * as api from "../../api/endpoints";
import { ApiError } from "../../api/client";
import { S } from "../../lib/strings";
import { apiErrorText } from "../../lib/api-error";
import { useAuth } from "../../state/auth";
import { omitsOldPassword } from "../../lib/account-menu";
import { failureNode } from "../../lib/failure";

export function ChangePasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  // Mounted only while open (and through its exit, DialogPresence), so every opening starts blank.
  return (
    <DialogPresence when={open}>
      {(_, presence) => <ChangePasswordForm onClose={onClose} {...presence} />}
    </DialogPresence>
  );
}

const EMPTY = { oldPassword: "", newPassword: "", confirmPassword: "" };

function ChangePasswordForm({
  onClose,
  open,
  onOpenChangeComplete,
}: { onClose: () => void } & Required<DialogPresenceProps>) {
  const { refresh, desktopMode, sessionVia } = useAuth();
  // The shell's own window and a first-login session set the password without the old one —
  // for them the current password is random and was never shown (see omitsOldPassword). Both
  // fields are needed, not the session's origin alone: they are what the server's own gate
  // reads, and a field it wants but the form leaves out fails the request.
  const noOldPassword = omitsOldPassword({ desktopMode, sessionVia });
  const form = useFormDraft(EMPTY);
  const { oldPassword, newPassword, confirmPassword } = form.draft;
  /**
   * What the server refused, on the field it is about; a save it could not complete carries
   * 「[报告问题]」. Cleared by the next keystroke.
   */
  const [refused, setRefused] = useState<{ old?: ReactNode; new?: ReactNode }>({});
  const [busy, setBusy] = useState(false);
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });

  const mismatch = confirmPassword !== "" && newPassword !== confirmPassword;
  const complete =
    (noOldPassword || oldPassword !== "") && newPassword !== "" && confirmPassword !== "";
  const valid = complete && !mismatch;
  // Checked on Save; after the first press, as the fields change.
  const [submitted, setSubmitted] = useState(false);
  const missing = (value: string, text: string) => (submitted && value === "" ? text : undefined);
  const oldError = refused.old ?? missing(oldPassword, S.account.oldPasswordRequired);
  const newError = refused.new ?? missing(newPassword, S.account.newPasswordRequired);
  const confirmError =
    missing(confirmPassword, S.account.confirmPasswordRequired) ??
    (submitted && mismatch ? S.account.passwordMismatch : undefined);

  const edit = (patch: Partial<typeof EMPTY>) => {
    form.patch(patch);
    setRefused({});
  };

  const submit = async () => {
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
    setBusy(true);
    setRefused({});
    try {
      await api.changePassword(noOldPassword ? { newPassword } : { oldPassword, newPassword });
      // Saved: forget the form now, not at unmount. Re-reading the session next may redirect, and
      // the leave guard would hold that over a form with nothing left unsaved.
      discardUnsaved(form.scope);
      await refresh();
      onClose();
    } catch (e) {
      // Route by error code: invalid_password is about the NEW password's strength;
      // password_mismatch (and anything unrecognized) is about the current one.
      if (e instanceof ApiError && e.code === "invalid_password") {
        setRefused({ new: apiErrorText(e) });
      } else {
        setRefused({ old: failureNode(e, { what: "a password could not be changed" }) });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) requestClose();
      }}
      onOpenChangeComplete={onOpenChangeComplete}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{S.account.changePassword}</DialogTitle>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <FieldGroup className="gap-4">
            {!noOldPassword && (
              <PasswordField
                label={S.account.oldPassword}
                value={oldPassword}
                onChange={(value) => edit({ oldPassword: value })}
                error={oldError}
                description={S.account.oldPasswordHint}
                autoComplete="current-password"
                autoFocus
              />
            )}
            <PasswordField
              label={S.account.newPassword}
              value={newPassword}
              onChange={(value) => edit({ newPassword: value })}
              error={newError}
              description={S.auth.passwordHint}
              autoComplete="new-password"
              autoFocus={noOldPassword}
            />
            <PasswordField
              label={S.account.confirmPassword}
              value={confirmPassword}
              onChange={(value) => edit({ confirmPassword: value })}
              error={confirmError}
              autoComplete="new-password"
            />
          </FieldGroup>
          {/* A submit button inside the form: Enter in a field saves, as Save does. */}
          <DialogFooter className="mt-6">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={requestClose}
              disabled={busy}
            >
              {S.common.cancel}
            </Button>
            <Button type="submit" size="sm" disabled={busy}>
              {busy && <Spinner />}
              {S.common.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * One password field: its label, the field, and under it what the server refused (or the
 * mismatch) in place of its standing hint. The field is described by whichever shows, so a
 * screen reader hears the refusal with the field.
 */
function PasswordField({
  label,
  value,
  onChange,
  error,
  description,
  autoComplete,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error: ReactNode | undefined;
  description?: string;
  autoComplete: string;
  autoFocus?: boolean;
}) {
  const id = useId();
  const under = `${id}-under`;
  const invalid = error !== undefined && error !== null && error !== false;
  return (
    <Field data-invalid={invalid || undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <PasswordInput
        id={id}
        required
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={invalid || undefined}
        {...(invalid || description !== undefined ? { "aria-describedby": under } : {})}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
      />
      {invalid ? (
        <FieldError id={under}>{error}</FieldError>
      ) : (
        description !== undefined && <FieldDescription id={under}>{description}</FieldDescription>
      )}
    </Field>
  );
}
