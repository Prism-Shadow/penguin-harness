/**
 * Settings › Account: the avatar and nickname the account shows itself by, its password, and
 * signing out — what the Profile page, the Account page and the account menu's Sign out held.
 *
 * The profile exists in every session, the desktop shell's own window included (a profile is
 * display data, so there is no old password for the server to check). The password row is there
 * only where a password can be changed (`offersChangePassword`), and Sign out only outside the
 * desktop shell's own window, whose session is the window itself.
 *
 * Choosing an image applies it at once: a picture is direct manipulation with nothing to review.
 * The nickname is typed, so it saves explicitly: the card's footer (Reset, Save) unfolds while the
 * trimmed text differs from the stored nickname; a blank box saved clears it (the placeholder says
 * what is shown then). Leaving the page with an unsaved nickname asks first (the app's
 * NavigationGuard). The avatar's Restore default asks first: it deletes the uploaded picture. Nothing is applied
 * optimistically: a write that fails leaves the screen agreeing with the server and says so.
 */
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import type { UpdateProfileRequest, UserInfo } from "@prismshadow/penguin-server/api";
import {
  Alert,
  AlertDescription,
  Avatar,
  AvatarFallback,
  AvatarImage,
  Button,
  Input,
  Spinner,
} from "@prismshadow/penguin-kit";
import { toastSuccess, useFormDraft, useSaving } from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  AvatarPicker,
  ChangePasswordDialog,
  failureNode,
  isDesktopShellWindow,
  offersChangePassword,
  useAuth,
} from "@prismshadow/penguin-web/internal";
import { profileControls } from "./lib/profile-form";
import { SETTINGS_SCOPE } from "./lib/unsaved/scopes";
import { ConfirmDialog, SettingsCard, SettingsFormFooter, SettingsRow } from "./settings-kit";
import { KeyRoundIcon, LogOutIcon, UserPenIcon } from "kubai-icons-react/line";

/** Which row is mid-write. One at a time, so the busy mark always names the row being used. */
type PendingWrite = "avatar" | "nickname";

export function AccountPage() {
  const { user, setUserInfo, sessionVia, logout } = useAuth();
  const navigate = useNavigate();
  /** The typed nickname against the stored one; trimmed before comparing, as Save stores it. */
  const nickname = useFormDraft(user?.displayName ?? "", {
    scope: SETTINGS_SCOPE,
    normalize: (value) => value.trim(),
  });
  const [error, setError] = useState<ReactNode>(null);
  const [pending, setPending] = useState<PendingWrite | null>(null);
  const [changingPassword, setChangingPassword] = useState(false);
  const [confirmingLogout, setConfirmingLogout] = useState(false);
  useSaving(pending === "nickname", SETTINGS_SCOPE);

  /**
   * One patch out, and the row that comes back becomes the auth state: the sidebar's account
   * row and the account menu read it, so they change with this call.
   */
  const send = async (patch: UpdateProfileRequest): Promise<UserInfo | null> => {
    try {
      const res = await api.updateProfile(patch);
      setUserInfo(res.user);
      toastSuccess(S.common.saved);
      return res.user;
    } catch (e) {
      setError(failureNode(e, { what: "a profile could not be saved" }));
      return null;
    }
  };

  /** Every control goes through here, so two writes are never in flight together. */
  const run = async (what: PendingWrite, body: () => Promise<unknown>): Promise<void> => {
    if (pending !== null) return;
    setPending(what);
    setError(null);
    try {
      await body();
    } finally {
      setPending(null);
    }
  };

  if (!user) return null;
  const controls = profileControls(user, nickname.draft);
  const busy = pending !== null;

  const saveNickname = () =>
    void run("nickname", async () => {
      // The stored value becomes the field's only once it landed, so a failed save keeps the text.
      const stored = await send({ displayName: controls.nicknameToStore });
      if (stored !== null) nickname.adopt(stored.displayName ?? "");
    });

  return (
    <>
      <SettingsCard
        anchor="profile"
        title={S.settingsPage.sections.profile}
        footer={
          <SettingsFormFooter
            dirty={nickname.dirty}
            busy={pending === "nickname"}
            onReset={() => {
              nickname.reset();
              setError(null);
            }}
            onSave={saveNickname}
            saveLabel={S.common.save}
            resetLabel={S.common.reset}
          />
        }
      >
        <SettingsRow
          anchor="avatar"
          label={S.profile.avatar}
          description={S.profile.avatarHint}
          tile={false}
          media={
            <Avatar aria-hidden className="size-8">
              {user.avatar !== undefined && <AvatarImage src={user.avatar} alt="" />}
              <AvatarFallback />
            </Avatar>
          }
        >
          <AvatarPicker
            size="sm"
            hasPicture={controls.canRestoreAvatar}
            busy={busy}
            run={(work) => run("avatar", work)}
            save={async (avatar) => {
              await send({ avatar });
            }}
            onError={setError}
          >
            {pending === "avatar" && <Spinner aria-label={S.common.saving} />}
          </AvatarPicker>
        </SettingsRow>
        <SettingsRow
          anchor="nickname"
          icon={UserPenIcon}
          label={S.profile.displayName}
          description={S.settingsPage.hints.nickname}
          labelFor="account-nickname"
        >
          {(describedBy) => (
            <div data-field className="w-56 max-w-full @max-lg:w-full">
              <Input
                id="account-nickname"
                {...(describedBy !== undefined ? { "aria-describedby": describedBy } : {})}
                maxLength={32}
                value={nickname.draft}
                placeholder={S.profile.displayNamePlaceholder}
                disabled={busy}
                onChange={(e) => {
                  nickname.setDraft(e.target.value);
                  setError(null);
                }}
                onKeyDown={(e) => {
                  // The form's only typed field: Enter is its Save.
                  if (e.key === "Enter" && !busy && controls.canSaveNickname) saveNickname();
                }}
              />
            </div>
          )}
        </SettingsRow>
      </SettingsCard>
      {/* A failure, where both rows can say it: a write here changes the sidebar too. */}
      {error !== null && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {(offersChangePassword({ sessionVia }) || !isDesktopShellWindow({ sessionVia })) && (
        <SettingsCard title={S.settingsPage.sections.signIn}>
          {offersChangePassword({ sessionVia }) && (
            <SettingsRow
              anchor="password"
              icon={KeyRoundIcon}
              label={S.account.password}
              description={S.settingsPage.hints.password}
            >
              <Button size="sm" variant="outline" onClick={() => setChangingPassword(true)}>
                {S.account.changePassword}
              </Button>
            </SettingsRow>
          )}
          {!isDesktopShellWindow({ sessionVia }) && (
            <SettingsRow
              anchor="logout"
              icon={LogOutIcon}
              label={S.settingsPage.signedInAs(user.displayName ?? user.userId)}
              description={S.settingsPage.hints.signOut}
            >
              <Button size="sm" variant="destructive" onClick={() => setConfirmingLogout(true)}>
                {S.auth.logout}
              </Button>
            </SettingsRow>
          )}
        </SettingsCard>
      )}
      <ChangePasswordDialog open={changingPassword} onClose={() => setChangingPassword(false)} />
      <ConfirmDialog
        open={confirmingLogout}
        title={S.auth.logoutConfirmTitle}
        onClose={() => setConfirmingLogout(false)}
        onConfirm={() => {
          setConfirmingLogout(false);
          void logout().then(() => navigate("/login"));
        }}
        confirmLabel={S.auth.logout}
        cancelLabel={S.common.cancel}
      >
        {S.auth.logoutConfirmBody}
      </ConfirmDialog>
    </>
  );
}
