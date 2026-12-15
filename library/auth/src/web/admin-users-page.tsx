/**
 * User management (admin only): user list + create / reset password / delete. Rendered as
 * a page of the Settings dialog rather than a routed page of its own.
 * Registration is closed: new users are created here, with the initial password set by the admin and
 * communicated offline; deleting a user also deletes all their Projects (including data directories),
 * with a confirmation dialog.
 *
 * The create and reset dialogs are typed forms under the settings commit model. Their footer
 * verb is always pressable (the kit's Forms pattern): pressing it checks the fields, says what is
 * wrong under each and puts the caret in the first; after that the fields are rechecked as they
 * change. Closing one with anything typed asks first. Each form is mounted
 * only while its dialog is open, so every opening starts empty.
 */
import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import type { UserInfo } from "@prismshadow/penguin-server/api";
import { EllipsisIcon } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  PasswordInput,
  Skeleton,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@prismshadow/penguin-kit";
import { useFormDraft, useGuardedClose } from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import {
  ApiError,
  S,
  USERNAME_PATTERN,
  apiErrorText,
  failureNode,
  formatDateTime,
  useAuth,
} from "@prismshadow/penguin-web/internal";

/** A failure the page or the dialog could not get past, said where it happened. */
function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <Alert variant="destructive">
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}

export function AdminUsersSection() {
  const { user, desktopMode } = useAuth();
  const [users, setUsers] = useState<UserInfo[] | null>(null);
  const [listError, setListError] = useState<ReactNode>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [resetting, setResetting] = useState<UserInfo | null>(null);
  const [deleting, setDeleting] = useState<UserInfo | null>(null);

  const reload = useCallback(async () => {
    try {
      setUsers((await api.adminListUsers()).users);
      setListError(null);
    } catch (e) {
      setListError(failureNode(e, { what: "the users could not be listed" }));
    }
  }, []);

  useEffect(() => {
    if (user?.isAdmin && !desktopMode) void reload();
  }, [user?.isAdmin, desktopMode, reload]);

  // Registry guard fallback: the settings dialog never offers this page to non-admins or
  // in desktop mode (where the server rejects the admin-user routes, desktop_single_user);
  // render nothing rather than half a surface if reached anyway.
  if (user && (!user.isAdmin || desktopMode)) return null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <Button size="sm" onClick={() => setCreateOpen(true)}>
          {S.admin.createUser}
        </Button>
      </div>

      {users === null ? (
        <div aria-busy className="flex flex-col gap-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-9 w-full" />
          ))}
        </div>
      ) : (
        // The role and the actions are as wide as their content; the username takes the rest and
        // wraps anywhere, so a long name never pushes the actions out of the dialog and the
        // created line has the room it needs.
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-full">{S.common.username}</TableHead>
              <TableHead className="w-px">{S.common.role}</TableHead>
              {/* The head's end padding is the small ghost button's own inset (its padding and
                  its 1px border), and the actions cell has none: the last label then ends on
                  the head text's end edge with nothing passing the cell, so the table never
                  scrolls sideways by a hair (which armed the container's end fade). */}
              <TableHead className="w-px text-right sm:pe-[calc(var(--spacing)*2.5+1px)]">
                <span className="max-sm:sr-only">{S.common.actions}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map((u) => (
              <TableRow key={u.userId}>
                <TableCell className="font-medium whitespace-normal wrap-anywhere">
                  <span className="inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="min-w-0">{u.userId}</span>
                    {u.passwordIsInitial && (
                      <Badge variant="outline">{S.admin.initialPasswordFlag}</Badge>
                    )}
                  </span>
                  {/* The nickname under the id, not instead of it: every other control on the
                        row acts on the id, and a list that showed only the chosen name would
                        leave an admin guessing which account they are resetting. */}
                  {u.displayName !== undefined && (
                    <p className="text-xs font-normal text-muted-foreground">{u.displayName}</p>
                  )}
                  {/* The creation date under the name: a column of its own left the name too
                      little room in the dialog. */}
                  <p className="text-xs font-normal text-muted-foreground tabular-nums">
                    {S.common.created} {formatDateTime(u.createdAt)}
                  </p>
                </TableCell>
                <TableCell>
                  <Badge variant="secondary">
                    {u.isAdmin ? S.admin.roleAdmin : S.admin.roleUser}
                  </Badge>
                </TableCell>
                <TableCell className="text-right sm:pe-0">
                  {/* At phone width the two actions fold into the row's menu. */}
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={S.admin.rowActions(u.userId)}
                          className="sm:hidden"
                        />
                      }
                    >
                      <EllipsisIcon />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => setResetting(u)}>
                        {S.admin.resetPassword}
                      </DropdownMenuItem>
                      {!u.isAdmin && (
                        <DropdownMenuItem variant="destructive" onClick={() => setDeleting(u)}>
                          {S.common.delete}
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <div className="flex min-w-max justify-end gap-1 max-sm:hidden">
                    <Button size="sm" variant="ghost" onClick={() => setResetting(u)}>
                      {S.admin.resetPassword}
                    </Button>
                    {/* Delete keeps its slot on rows that cannot be deleted (as Project members), so
                        Reset password sits at one x on every row. */}
                    <span className="flex w-16 justify-end">
                      {!u.isAdmin && (
                        <Button size="sm" variant="ghost" onClick={() => setDeleting(u)}>
                          {S.common.delete}
                        </Button>
                      )}
                    </span>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {listError && <ErrorNote>{listError}</ErrorNote>}

      <CreateUserDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onDone={() => {
          setCreateOpen(false);
          void reload();
        }}
      />
      <ResetPasswordDialog user={resetting} onClose={() => setResetting(null)} />
      <DeleteUserDialog
        user={deleting}
        onClose={() => setDeleting(null)}
        onDone={() => {
          setDeleting(null);
          void reload();
        }}
      />
    </div>
  );
}

/**
 * One labelled box of these forms: the label, the box, and under it what is wrong with it in
 * place of its standing hint. The box is described by whichever shows.
 */
function FormField({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error: ReactNode | undefined;
  children: (props: {
    id: string;
    "aria-invalid": true | undefined;
    "aria-describedby": string | undefined;
  }) => ReactNode;
}) {
  const id = useId();
  const under = `${id}-under`;
  const invalid = error !== undefined && error !== null && error !== false;
  return (
    <Field data-invalid={invalid || undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {children({
        id,
        "aria-invalid": invalid || undefined,
        "aria-describedby": invalid || hint !== undefined ? under : undefined,
      })}
      {invalid ? (
        <FieldError id={under}>{error}</FieldError>
      ) : (
        hint !== undefined && <FieldDescription id={under}>{hint}</FieldDescription>
      )}
    </Field>
  );
}

function CreateUserDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  return open ? <CreateUserForm onClose={onClose} onDone={onDone} /> : null;
}

function CreateUserForm({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const form = useFormDraft({ userId: "", password: "" });
  /** What the server refused, on the field it is about. Cleared by the next keystroke. */
  const [refused, setRefused] = useState<{ userId?: ReactNode; password?: ReactNode }>({});
  const [busy, setBusy] = useState(false);
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });
  const id = form.draft.userId.trim();
  const { password } = form.draft;
  const idBroken = id !== "" && !USERNAME_PATTERN.test(id);
  const valid = id !== "" && !idBroken && password !== "";
  // Checked on Create; after the first press, as the fields change.
  const [submitted, setSubmitted] = useState(false);
  const idError = !submitted
    ? undefined
    : id === ""
      ? S.admin.usernameRequired
      : idBroken
        ? S.auth.usernameHint
        : undefined;
  const passwordError = submitted && password === "" ? S.admin.passwordRequired : undefined;

  const edit = (patch: { userId?: string; password?: string }) => {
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
      await api.adminCreateUser({ userId: id, password });
      onDone();
    } catch (e) {
      // Route by error code: invalid_password is about the password's strength;
      // user_exists (and anything unrecognized) is about the id.
      if (e instanceof ApiError && e.code === "invalid_password") {
        setRefused({ password: apiErrorText(e) });
      } else {
        setRefused({ userId: failureNode(e, { what: "a user could not be created" }) });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{S.admin.createUser}</DialogTitle>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <FieldGroup className="gap-4">
            <FormField
              label={S.common.username}
              hint={S.auth.usernameHint}
              error={refused.userId ?? idError}
            >
              {(props) => (
                <Input
                  {...props}
                  required
                  value={form.draft.userId}
                  onChange={(e) => edit({ userId: e.target.value })}
                  autoComplete="off"
                  autoFocus
                />
              )}
            </FormField>
            <FormField
              label={S.admin.initialPassword}
              hint={S.auth.passwordHint}
              error={refused.password ?? passwordError}
            >
              {(props) => (
                <PasswordInput
                  {...props}
                  required
                  value={password}
                  onChange={(e) => edit({ password: e.target.value })}
                  autoComplete="new-password"
                />
              )}
            </FormField>
            {USERNAME_PATTERN.test(id) && (
              <p className="text-xs text-muted-foreground">
                {S.admin.defaultProjectNote(`${id}-default_project`)}
              </p>
            )}
          </FieldGroup>
          {/* A submit button inside the form: Enter in a field creates, as Create does. */}
          <DialogFooter className="mt-6">
            <Button type="button" variant="outline" onClick={requestClose} disabled={busy}>
              {S.common.cancel}
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Spinner />}
              {S.common.create}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ResetPasswordDialog({ user, onClose }: { user: UserInfo | null; onClose: () => void }) {
  return user === null ? null : (
    <ResetPasswordForm key={user.userId} user={user} onClose={onClose} />
  );
}

function ResetPasswordForm({ user, onClose }: { user: UserInfo; onClose: () => void }) {
  const form = useFormDraft("");
  const [refused, setRefused] = useState<ReactNode>(undefined);
  const [busy, setBusy] = useState(false);
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });
  const password = form.draft;
  const [submitted, setSubmitted] = useState(false);
  const passwordError = submitted && password === "" ? S.admin.passwordRequired : undefined;

  const submit = async () => {
    if (busy) return;
    setSubmitted(true);
    if (password === "") {
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLElement>('[data-slot="dialog-content"] [aria-invalid="true"]')
          ?.focus(),
      );
      return;
    }
    setBusy(true);
    setRefused(undefined);
    try {
      await api.adminResetPassword(user.userId, { password });
      onClose();
    } catch (e) {
      setRefused(failureNode(e, { what: "a user's password could not be reset" }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{S.admin.resetPasswordTitle(user.userId)}</DialogTitle>
          <DialogDescription>{S.admin.resetPasswordNote}</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <FieldGroup className="gap-4">
            <FormField
              label={S.admin.initialPassword}
              hint={S.auth.passwordHint}
              error={refused ?? passwordError}
            >
              {(props) => (
                <PasswordInput
                  {...props}
                  required
                  value={password}
                  onChange={(e) => {
                    form.setDraft(e.target.value);
                    setRefused(undefined);
                  }}
                  autoComplete="new-password"
                  autoFocus
                />
              )}
            </FormField>
          </FieldGroup>
          <DialogFooter className="mt-6">
            <Button type="button" variant="outline" onClick={requestClose} disabled={busy}>
              {S.common.cancel}
            </Button>
            <Button type="submit" disabled={busy}>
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
 * Deleting a user takes two presses inside the confirmation: Delete, then Confirm. It removes
 * every Project the user owns with its data, which no other delete in the app reaches.
 */
function DeleteUserDialog({
  user,
  onClose,
  onDone,
}: {
  user: UserInfo | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    setConfirmed(false);
    setError(null);
  }, [user]);

  const doDelete = async () => {
    if (!user) return;
    setBusy(true);
    setError(null);
    try {
      await api.adminDeleteUser(user.userId);
      onDone();
    } catch (e) {
      setError(failureNode(e, { what: "a user could not be deleted" }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AlertDialog
      open={user !== null}
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{user ? S.admin.deleteUserTitle(user.userId) : ""}</AlertDialogTitle>
          <AlertDialogDescription>
            {user ? S.admin.deleteUserConfirm(user.userId) : ""}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <ErrorNote>{error}</ErrorNote>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{S.common.cancel}</AlertDialogCancel>
          {confirmed ? (
            <Button variant="destructive" disabled={busy} onClick={() => void doDelete()}>
              {busy && <Spinner />}
              {S.common.confirm}
            </Button>
          ) : (
            <Button variant="destructive" onClick={() => setConfirmed(true)}>
              {S.common.delete}
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
