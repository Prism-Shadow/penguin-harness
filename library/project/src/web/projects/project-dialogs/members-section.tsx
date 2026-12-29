/**
 * Project settings, Members: who can open the Project, with the owner's add row above. Adding writes
 * at once; removing revokes access at once, so it asks first.
 */
import { useState } from "react";
import {
  Avatar,
  AvatarFallback,
  Badge,
  Button,
  Field,
  Input,
  Item,
  ItemActions,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@prismshadow/penguin-kit";
import {
  ConfirmDialog,
  SettingsSection,
} from "@prismshadow/penguin-library-setting/web/settings-kit";
import * as api from "@prismshadow/penguin-web/internal";
import { S, toastApiError, useAuth } from "@prismshadow/penguin-web/internal";
import { PageLoading, usePageRead } from "./shared";

export function MembersSection({ projectId, isOwner }: { projectId: string; isOwner: boolean }) {
  const { user } = useAuth();
  const {
    value: members,
    setValue: setMembers,
    error,
  } = usePageRead(
    async () => (await api.listMembers(projectId)).members,
    "a Project's members could not be listed",
  );
  const [newMemberId, setNewMemberId] = useState("");
  /** The member whose removal awaits confirmation: it revokes their access at once. */
  const [removing, setRemoving] = useState<string | null>(null);
  const reload = async () => setMembers((await api.listMembers(projectId)).members);

  const addMember = async () => {
    if (!newMemberId.trim()) return;
    try {
      await api.addMember(projectId, { userId: newMemberId.trim() });
      // Emptied only of what was sent: more may have been typed while it was on its way.
      setNewMemberId((id) => (id === newMemberId ? "" : id));
      await reload();
    } catch (e) {
      toastApiError(e);
    }
  };

  const doRemove = async (memberId: string) => {
    try {
      await api.removeMember(projectId, memberId);
      await reload();
    } catch (e) {
      toastApiError(e);
    }
  };

  if (members === null) {
    return (
      <PageLoading
        error={error}
        className="gap-2"
        rows={["h-12 w-full", "h-12 w-full", "h-12 w-2/3"]}
      />
    );
  }
  return (
    <SettingsSection>
      {/* The owner adds by username; a new member always joins with the member role. */}
      {isOwner && (
        <Field orientation="horizontal">
          <Input
            aria-label={S.common.username}
            placeholder={S.common.username}
            value={newMemberId}
            onChange={(e) => setNewMemberId(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void addMember();
            }}
          />
          {/* Beside the input it submits, at the input's height. */}
          <Button
            variant="outline"
            className="shrink-0"
            disabled={!newMemberId.trim()}
            onClick={() => void addMember()}
          >
            {S.project.addMember}
          </Button>
        </Field>
      )}
      <ItemGroup aria-label={S.project.settingsTabMembers}>
        {members.map((m) => (
          <Item key={m.userId} variant="outline" size="sm">
            <ItemMedia>
              <Avatar size="sm">
                <AvatarFallback />
              </Avatar>
            </ItemMedia>
            <ItemContent>
              <ItemTitle>{m.userId}</ItemTitle>
            </ItemContent>
            {/* Remove has a slot on every row, empty where it isn't offered: the roles end on one x. */}
            <ItemActions className="min-h-7">
              <Badge variant="secondary">{S.project.roleName(m.role)}</Badge>
              {isOwner && (
                <span className="flex w-18 justify-end">
                  {m.role !== "owner" && m.userId !== user?.userId && (
                    <Button size="sm" variant="ghost" onClick={() => setRemoving(m.userId)}>
                      {S.project.removeMember}
                    </Button>
                  )}
                </span>
              )}
            </ItemActions>
          </Item>
        ))}
      </ItemGroup>
      <ConfirmDialog
        open={removing !== null}
        title={S.project.removeMemberTitle}
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          if (removing !== null) void doRemove(removing);
          setRemoving(null);
        }}
        confirmLabel={S.project.removeMember}
        cancelLabel={S.common.cancel}
      >
        {removing !== null ? S.project.removeMemberConfirm(removing) : ""}
      </ConfirmDialog>
    </SettingsSection>
  );
}
