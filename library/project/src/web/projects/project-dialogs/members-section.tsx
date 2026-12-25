/**
 * Project settings, Members: who can open the Project, as the kit's item list (the person glyph,
 * user id, the role in the reader's language on one badge style, Remove), with the owner's add
 * row above it. Adding writes at once; removing
 * revokes access at once, so it asks first.
 */
import { useEffect, useState, type ReactNode } from "react";
import type { MemberInfo } from "@prismshadow/penguin-server/api";
import {
  Alert,
  AlertDescription,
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
  Skeleton,
} from "@prismshadow/penguin-kit";
import {
  ConfirmDialog,
  SettingsSection,
} from "@prismshadow/penguin-library-setting/web/settings-kit";
import * as api from "@prismshadow/penguin-web/internal";
import { S, toastApiError, useAuth, failureNode } from "@prismshadow/penguin-web/internal";

export function MembersSection({ projectId, isOwner }: { projectId: string; isOwner: boolean }) {
  const { user } = useAuth();
  const [members, setMembers] = useState<MemberInfo[] | null>(null);
  const [newMemberId, setNewMemberId] = useState("");
  const [loadError, setLoadError] = useState<ReactNode>(null);
  /** The member whose removal awaits confirmation: it revokes their access at once. */
  const [removing, setRemoving] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setMembers(null);
    setLoadError(null);
    api
      .listMembers(projectId)
      .then((res) => {
        if (!cancelled) setMembers(res.members);
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setLoadError(failureNode(e, { what: "a Project's members could not be listed" }));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const addMember = async () => {
    if (!newMemberId.trim()) return;
    try {
      await api.addMember(projectId, { userId: newMemberId.trim() });
      // Emptied only of what was sent: more may have been typed while it was on its way.
      setNewMemberId((id) => (id === newMemberId ? "" : id));
      const res = await api.listMembers(projectId);
      setMembers(res.members);
    } catch (e) {
      toastApiError(e);
    }
  };

  const doRemove = async (memberId: string) => {
    try {
      await api.removeMember(projectId, memberId);
      const res = await api.listMembers(projectId);
      setMembers(res.members);
    } catch (e) {
      toastApiError(e);
    }
  };

  if (loadError) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{loadError}</AlertDescription>
      </Alert>
    );
  }
  if (members === null) {
    return (
      <div className="flex flex-col gap-2" aria-busy="true" aria-label={S.common.loading}>
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-2/3" />
      </div>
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
            {/* Every row is a button's height, with or without Remove; while the viewer can
                remove members, Remove has a slot of its own on every row (empty on the owner's
                and the viewer's own), so the role badges end on one x. */}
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
