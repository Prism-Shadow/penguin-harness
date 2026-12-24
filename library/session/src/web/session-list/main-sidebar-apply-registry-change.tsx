import { useEffect, useRef } from "react";
import { toast } from "@prismshadow/penguin-kit";
import {
  S,
  api,
  machineForSession,
  toastApiError,
  workspaceGroupKey,
} from "@prismshadow/penguin-web/internal";

import {
  countForQuestion,
  deleteWorkspaceGroup,
  isOutdatedMachine,
  type DeleteWorkspaceTarget,
} from "./delete-workspace";
import { afterLeaving } from "./leaving-row";
import { releaseSessionCache } from "../lib/session-cache-release";
import {
  registerWorkspace,
  saveWorkspaceRegistry,
  setWorkspaceAlias,
  unregisterWorkspace,
  type WorkspaceEntry,
} from "./workspace-registry";

import type { useMainSidebarNewEntity } from "./main-sidebar-new-entity";

/** How long a question may wait for its numbers before it opens with their place kept. */
const COUNT_WAIT_MS = 1000;

/** Consecutive live main statements 125..131, called once in original hook order. */
export function useMainSidebarApplyRegistryChange(
  scope: ReturnType<typeof useMainSidebarNewEntity>,
) {
  const {
    machineLabels,
    currentProjectId,
    registeredWorkspaces,
    setRegisteredWorkspaces,
    renamingWorkspace,
    setRenamingWorkspace,
    workspaceAliasText,
    setWorkspaceAliasText,
    deletingWorkspace,
    setDeletingWorkspace,
    deletingWorkspaceBusy,
    setDeletingWorkspaceBusy,
    shownGroup,
    setShownGroup,
    rootRef,
    allSessions,
    activeSessionId,
    newChat,
    archiveGroup,
    mineRef,
    leftRef,
  } = scope;

  /** Persist-if-changed for every registry mutation (register / alias / unregister share the same-reference fast exit). */
  const applyRegistryChange = (next: readonly WorkspaceEntry[]) => {
    if (next === registeredWorkspaces) return;
    setRegisteredWorkspaces(next);
    saveWorkspaceRegistry(currentProjectId, next);
  };

  /**
   * 新建工作区: register the browsed pick so it surfaces as a group immediately, Sessions
   * or not. An empty registered group is appended and nothing pins or orders it yet, so it
   * lands last — scroll to it, or to the group that was already there: below the rows on
   * screen the click would read as a no-op.
   */
  const addWorkspace = (path: string, machineId?: string | null) => {
    const next = registerWorkspace(registeredWorkspaces, path, machineId ?? undefined);
    applyRegistryChange(next);
    setShownGroup(workspaceGroupKey(path, machineId ?? null));
  };

  const groupElement = (key: string) =>
    [...(rootRef.current?.querySelectorAll<HTMLElement>("[data-group-key]") ?? [])].find(
      (el) => el.dataset.groupKey === key,
    );

  // Every render until the folder is drawn: the group list is what brings it.
  useEffect(() => {
    if (shownGroup === null) return;
    const group = groupElement(shownGroup);
    if (group === undefined) return;
    group.scrollIntoView({ block: "nearest" });
    setShownGroup(null);
  });

  /**
   * The ssh alias of a group's machine, or null for this server's own groups — what a name
   * is qualified with. An unlabelled machine (the list is admin-only, and a machine can also
   * drop out of the ssh config) falls back to its id: honest, where inventing a name is not.
   */
  const machineNameOf = (machineId: string | null): string | null =>
    machineId === null ? null : (machineLabels.get(machineId) ?? machineId);

  /** Open the alias editor pre-filled with the current alias ("" = following the basename). */
  const openRenameWorkspace = (path: string, machineId: string | null) => {
    setWorkspaceAliasText(
      registeredWorkspaces.find((e) => e.path === path && (e.machineId ?? null) === machineId)
        ?.alias ?? "",
    );
    setRenamingWorkspace({ path, machineId });
  };

  /**
   * Commit the alias (blank reverts the label to the directory basename). Direct save — no
   * server, nothing destructive. Naming a group that was never registered registers it.
   */
  const confirmRenameWorkspace = (alias: string) => {
    if (!renamingWorkspace) return;
    applyRegistryChange(
      setWorkspaceAlias(
        registeredWorkspaces,
        renamingWorkspace.path,
        renamingWorkspace.machineId,
        alias,
      ),
    );
    setRenamingWorkspace(null);
  };

  /** The question last asked for: an answer to an earlier one, or to one closed, opens nothing. */
  const asked = useRef<{ projectId: string | null } | null>(null);
  const projectRef = useRef(currentProjectId);
  projectRef.current = currentProjectId;

  /** 删除工作区, from the group's menu: the question opens with what its server counts by then. */
  const askDeleteWorkspace = async (group: Omit<DeleteWorkspaceTarget, "asOf">) => {
    if (currentProjectId === null) return;
    const listed: DeleteWorkspaceTarget = { ...group, asOf: null };
    const projectId = currentProjectId;
    const mine = (asked.current = { projectId });
    const show = (target: DeleteWorkspaceTarget | null) => {
      if (asked.current === mine && projectRef.current === projectId) setDeletingWorkspace(target);
    };
    const slow = setTimeout(() => show({ ...listed, counting: true }), COUNT_WAIT_MS);
    try {
      show(
        await countForQuestion(listed, (of, machineId) =>
          api.countWorkspaceSessions(projectId, of, machineId),
        ),
      );
    } catch (error) {
      show(null);
      if (asked.current === mine) toastApiError(error);
    } finally {
      clearTimeout(slow);
    }
  };
  const closeDeleteWorkspace = () => {
    asked.current = null;
    setDeletingWorkspace(null);
  };

  /**
   * 删除工作区, once the shared ConfirmModal is confirmed (delete-workspace.ts): the group's
   * active conversations are archived on the server that holds them, then the group leaves the
   * list and its registry entry goes; disk is never touched. A group with none only loses its
   * entry, and one with conversations that came in since stays with them. A failed request keeps
   * the dialog open and everything as it was.
   */
  const confirmDeleteWorkspace = async () => {
    if (!deletingWorkspace || deletingWorkspaceBusy || currentProjectId === null) return;
    setDeletingWorkspaceBusy(true);
    const target = deletingWorkspace;
    leftRef.current = afterLeaving(groupElement(target.key));
    const projectId = currentProjectId;
    try {
      const outcome = await deleteWorkspaceGroup(target, {
        archive: (group, machineId, until) =>
          api.archiveWorkspaceSessions(projectId, group, machineId, until),
        leaveIfOpenIn: (key, kept) => {
          const going = allSessions.filter(
            (s) =>
              workspaceGroupKey(s.workspace, machineForSession(s.sessionId)) === key &&
              !kept.includes(s.sessionId),
          );
          for (const s of going) {
            releaseSessionCache(s.sessionId);
            mineRef.current.add(s.sessionId);
          }
          if (going.some((s) => s.sessionId === activeSessionId)) newChat();
        },
        archiveGroup,
        unregister: (path, machineId) =>
          applyRegistryChange(unregisterWorkspace(registeredWorkspaces, path, machineId)),
      });
      if (outcome.ok) {
        closeDeleteWorkspace();
        const { archived, stayed } = outcome;
        if (archived + stayed > 0) toast.success(S.chat.deleteWorkspaceArchived(archived, stayed));
      } else if (isOutdatedMachine(outcome.error, target.machineId)) {
        toast.error(S.chat.deleteWorkspaceMachineOutdated(machineNameOf(target.machineId) ?? ""));
      } else {
        toastApiError(outcome.error);
      }
    } finally {
      setDeletingWorkspaceBusy(false);
    }
  };
  return {
    ...scope,
    applyRegistryChange,
    addWorkspace,
    machineNameOf,
    openRenameWorkspace,
    confirmRenameWorkspace,
    askDeleteWorkspace,
    closeDeleteWorkspace,
    confirmDeleteWorkspace,
  };
}
