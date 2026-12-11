/**
 * Profile page of Settings: the avatar and nickname the account shows itself by.
 *
 * Unlike the Account page beside it, this one exists in every session — the desktop shell's
 * own token window included, which for a desktop install is the only session there is. A
 * profile is display data, so there is no old password for the server to check.
 *
 * Choosing an image applies it at once, because a picture is direct manipulation with nothing to
 * review before committing, and one staged behind a button is the kind of edit people set and
 * then lose by closing the dialog. Typed text is the one thing here that still needs an explicit
 * commit, so the nickname's Save sits in the dialog's fixed action row, live only while the
 * trimmed text differs from the stored nickname.
 * Leaving the page or the dialog with an unsaved nickname asks first (settings-dialog.tsx), and
 * the dialog does not close while a nickname write is in flight. Restore default is a write like
 * any other on both rows, so the two buttons next to one control never disagree about when they
 * act. The avatar's asks first: it deletes the uploaded picture, which only a fresh upload brings
 * back.
 *
 * The nickname's Restore default stands beside its field and keeps `shrink-0`, so a narrow dialog
 * takes width from the field: a squeezed CJK label would otherwise wrap one character a line.
 *
 * Nothing is applied optimistically: the preview and every other surface show what is STORED.
 * A write that fails therefore leaves the screen agreeing with the server and says so inline,
 * rather than showing a picture that silently disappears on the next load.
 */
import { useState, type ReactNode } from "react";

import type { UpdateProfileRequest, UserInfo } from "@prismshadow/penguin-server/api";
import {
  Alert,
  AlertDescription,
  Avatar,
  AvatarFallback,
  AvatarImage,
  Button,
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldSet,
  Input,
  Spinner,
} from "@prismshadow/penguin-kit";
import { avatarInitial, toastSuccess, useFormDraft, useSaving } from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import { S, AvatarPicker, useAuth, failureNode } from "@prismshadow/penguin-web/internal";
import { profileControls } from "./lib/profile-form";
import { SETTINGS_SCOPE } from "./lib/unsaved/scopes";
import { SettingsSection } from "./settings-kit";

/** Which row is mid-write. One at a time, so the busy mark always names the row being used. */
type PendingWrite = "avatar" | "nickname";

export function ProfileSection() {
  const { user, setUserInfo } = useAuth();
  /** The typed nickname against the stored one; trimmed before comparing, as Save stores it. */
  const nickname = useFormDraft(user?.displayName ?? "", {
    scope: SETTINGS_SCOPE,
    normalize: (value) => value.trim(),
  });
  const [error, setError] = useState<ReactNode>(null);
  const [pending, setPending] = useState<PendingWrite | null>(null);
  // A nickname write (Save, or Restore default) holds the dialog's close until it answers; an
  // avatar write is direct manipulation with no draft to lose, so it holds nothing.
  useSaving(pending === "nickname", SETTINGS_SCOPE);

  /**
   * One patch out, and the row that comes back becomes the auth state: the sidebar's user row,
   * the collapsed rail's trigger and the account menu's header all read it, so they change with
   * this call rather than on the next page load.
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

  /**
   * Every control goes through here, so two writes can never be in flight together and the last
   * failure is never left standing beside a control the user has since used again.
   */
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
      // The stored value becomes the field's only once it landed, so a failed save keeps the
      // text the user typed instead of snapping back.
      const stored = await send({ displayName: controls.nicknameToStore });
      if (stored !== null) nickname.adopt(stored.displayName ?? "");
    });

  return (
    <SettingsSection
      actions={
        <Button size="sm" disabled={busy || !controls.canSaveNickname} onClick={saveNickname}>
          {pending === "nickname" && <Spinner />}
          {S.common.save}
        </Button>
      }
    >
      <FieldSet>
        <FieldGroup>
          <Field>
            <FieldLabel info={S.profile.avatarInfo}>{S.profile.avatar}</FieldLabel>
            {/* The preview: what every other surface shows for this account, at a size that shows
                the crop, then the picker's own buttons, which wrap under it on a phone. */}
            <div className="flex flex-wrap items-center gap-3">
              <Avatar aria-hidden className="size-14">
                {user.avatar !== undefined && <AvatarImage src={user.avatar} alt="" />}
                <AvatarFallback className="text-lg font-medium">
                  {avatarInitial(user.displayName ?? user.userId, user.userId)}
                </AvatarFallback>
              </Avatar>
              <AvatarPicker
                hasPicture={controls.canRestoreAvatar}
                busy={busy}
                run={(work) => run("avatar", work)}
                save={async (avatar) => {
                  await send({ avatar });
                }}
                onError={setError}
              />
              {pending === "avatar" && <Spinner aria-label={S.common.saving} />}
            </div>
          </Field>
          <Field>
            <FieldLabel htmlFor="profile-nickname">{S.profile.displayName}</FieldLabel>
            <div className="flex items-center gap-2">
              <Input
                id="profile-nickname"
                className="min-w-0 sm:max-w-64"
                maxLength={32}
                value={nickname.draft}
                placeholder={S.profile.displayNamePlaceholder}
                disabled={busy}
                onChange={(e) => {
                  nickname.setDraft(e.target.value);
                  setError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !busy && controls.canSaveNickname) saveNickname();
                }}
              />
              <Button
                size="sm"
                variant="ghost"
                className="shrink-0"
                aria-label={S.profile.restoreDefaultOf(S.profile.displayName)}
                disabled={busy || !controls.canRestoreNickname}
                onClick={() =>
                  void run("nickname", async () => {
                    const stored = await send({ displayName: null });
                    if (stored !== null) nickname.adopt(stored.displayName ?? "");
                  })
                }
              >
                {S.profile.restoreDefault}
              </Button>
            </div>
            <FieldDescription>{S.profile.displayNameInfo}</FieldDescription>
          </Field>
        </FieldGroup>
      </FieldSet>
      {/* A failure, in the one place both rows can say it: a write here changes the sidebar as
          well as this page, so "it did not happen" has to be stated rather than left to the
          preview looking unchanged. */}
      {error !== null && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </SettingsSection>
  );
}
