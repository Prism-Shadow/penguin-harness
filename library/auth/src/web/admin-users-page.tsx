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
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { UserInfo } from "@prismshadow/penguin-server/api";
import { EllipsisIcon } from "lucide-react";
import { UserPlusIcon } from "kubai-icons-react/line";
import {
  Alert,
  AlertDescription,
  Avatar,
  AvatarFallback,
  AvatarImage,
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
  InsetGroup,
  InsetGroupContent,
  InsetGroupLabel,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  PasswordInput,
  Skeleton,
  Spinner,
} from "@prismshadow/penguin-kit";
import { useFormDraft, useGuardedClose } from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import {
  ControlIcon,
  ApiError,
  S,
  USERNAME_PATTERN,
  apiErrorText,
  failureNode,
  formatDateTime,
  useArrived,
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

/** `children` stand under the list, so they wait for it: it would push them away. */
export function AdminUsersSection({ children }: { children?: ReactNode }) {
  const { user } = useAuth();
  const [users, setUsers] = useState<UserInfo[] | null>(null);
  const [listError, setListError] = useState<ReactNode>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const createId = useId();
  const [resetting, setResetting] = useState<UserInfo | null>(null);
  const [deleting, setDeleting] = useState<UserInfo | null>(null);
  // What opened the dialog on screen. Each is mounted only while it is open, with the caret
  // already in its first field, so it cannot tell where focus came from: the page gives it back.
  const opener = useRef<HTMLElement | null>(null);
  const create = useRef<HTMLButtonElement | null>(null);
  const dialogOpen = createOpen || resetting !== null || deleting !== null;
  useEffect(() => {
    if (!dialogOpen) return;
    return () => {
      const back = opener.current;
      // A frame later, once the dialog has let go of focus; a deleted row has nothing to return to.
      requestAnimationFrame(() => (back?.isConnected === true ? back : create.current)?.focus());
    };
  }, [dialogOpen]);

  const reload = useCallback(async () => {
    try {
      setUsers((await api.adminListUsers()).users);
      setListError(null);
    } catch (e) {
      setListError(failureNode(e, { what: "the users could not be listed" }));
    }
  }, []);

  useEffect(() => {
    if (user?.isAdmin) void reload();
  }, [user?.isAdmin, reload]);

  const settled = users !== null || listError !== null;
  const arrived = useArrived(settled);

  // Registry guard fallback: the settings dialog never offers this page to non-admins; render
  // nothing rather than half a surface if reached anyway.
  if (user && !user.isAdmin) return null;

  return (
    <div className="flex flex-col gap-6">
      {/* One row per account, the macOS way: who it is at the start, its role and its menu at
          the end; adding an account is the card's last row. */}
      <InsetGroup>
        <InsetGroupLabel>{S.admin.users}</InsetGroupLabel>
        <InsetGroupContent data-settings-anchor="users">
          {!settled && (
            <Item size="sm" aria-busy>
              <Skeleton className="h-9 w-full" />
            </Item>
          )}
          {users?.map((u) => (
            <Item key={u.userId} size="sm">
              <ItemMedia>
                <Avatar aria-hidden className="size-8">
                  {u.avatar !== undefined && <AvatarImage src={u.avatar} alt="" />}
                  <AvatarFallback />
                </Avatar>
              </ItemMedia>
              <ItemContent>
                <ItemTitle className="flex-wrap font-normal">
                  <span className="min-w-0 wrap-anywhere">{u.userId}</span>
                  {u.passwordIsInitial && (
                    <Badge variant="outline">{S.admin.initialPasswordFlag}</Badge>
                  )}
                </ItemTitle>
                {/* The nickname beside the id, not instead of it: every action acts on the
                        id. The creation date follows. */}
                <ItemDescription className="tabular-nums">
                  {u.displayName !== undefined ? `${u.displayName} · ` : ""}
                  {S.common.created} {formatDateTime(u.createdAt)}
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <Badge variant="secondary">
                  {u.isAdmin ? S.admin.roleAdmin : S.admin.roleUser}
                </Badge>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={S.admin.rowActions(u.userId)}
                        onFocus={(e) => (opener.current = e.currentTarget)}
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
              </ItemActions>
            </Item>
          ))}
          {settled && (
            <Item size="sm">
              <ItemMedia variant="icon">
                <ControlIcon icon={UserPlusIcon} />
              </ItemMedia>
              <ItemContent>
                <ItemTitle id={createId} className="font-normal">
                  {S.admin.createUser}
                </ItemTitle>
                <ItemDescription>{S.settingsPage.hints.createUser}</ItemDescription>
              </ItemContent>
              <ItemActions>
                <Button
                  ref={create}
                  size="sm"
                  variant="outline"
                  aria-labelledby={createId}
                  onFocus={(e) => (opener.current = e.currentTarget)}
                  onClick={() => setCreateOpen(true)}
                >
                  {S.common.create}
                </Button>
              </ItemActions>
            </Item>
          )}
        </InsetGroupContent>
      </InsetGroup>
      {listError && <ErrorNote>{listError}</ErrorNote>}
      {arrived && children}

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
