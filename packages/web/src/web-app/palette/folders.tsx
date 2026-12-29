/** The palette's workspace folders, and the files in them. */
import { useMemo } from "react";
import { FileTextIcon, FolderIcon } from "kubai-icons-react/line";
import * as api from "../../api/endpoints";
import { LineIcon } from "../../components/ui/group-list";
import { matchItems } from "../../lib/palette/palette-match";
import { openPalette } from "../../lib/palette/palette-store";
import {
  inPlace,
  inPlaceProject,
  type PaletteItem,
  type PalettePlace,
  type PaletteQuery,
  type PaletteSourceResult,
} from "../../lib/palette/palette-types";
import { unanswered, usePaletteFetch } from "../../lib/palette/use-palette-fetch";
import {
  isTempWorkspace,
  workspaceGroupKey,
  workspaceGroupMachine,
  workspaceLabel,
} from "../../lib/session-grouping";
import { machineForSession } from "../../lib/session-machines";
import { S } from "../../lib/strings";
import { useAuth } from "../../state/auth";
import { useProject } from "../../state/project";
import { useSessions } from "../../state/sessions";
import type { ShellActions } from "./shell-actions";

const FOLDER_MARK = <LineIcon icon={FolderIcon} />;
const FILE_MARK = <LineIcon icon={FileTextIcon} />;

interface Folder {
  path: string;
  machineId: string | null;
}

/**
 * The folders conversations worked in, most recently used first: the loaded conversations' and
 * then, by the lists' own totals, those of conversations no page has reached. The temporary one
 * is not a folder.
 */
function useFolders(place: PalettePlace): Folder[] {
  const { sessions, workspaceLatestActiveByAgent } = useSessions();
  const { currentProject } = useProject();
  const here = inPlaceProject(place, currentProject?.projectId ?? null);
  return useMemo(() => {
    // The loaded conversations are the current Project's: another Project's folders are not known.
    if (!here) return [];
    const out = new Map<string, Folder>();
    for (const s of sessions) {
      if (s.source === "subagent" || s.source === "company" || isTempWorkspace(s.workspace))
        continue;
      const machineId = machineForSession(s.sessionId);
      const key = workspaceGroupKey(s.workspace, machineId);
      if (inPlace(place, machineId) && !out.has(key))
        out.set(key, { path: s.workspace, machineId });
    }
    const unread = new Map<string, string>();
    for (const latest of workspaceLatestActiveByAgent.values())
      for (const [key, at] of Object.entries(latest))
        if (!out.has(key) && at > (unread.get(key) ?? "")) unread.set(key, at);
    for (const [key] of [...unread].sort((a, b) => (a[1] < b[1] ? 1 : -1))) {
      const machineId = workspaceGroupMachine(key);
      const path = machineId === null ? key : key.slice(machineId.length + 1);
      if (inPlace(place, machineId) && !path.startsWith("\0") && !isTempWorkspace(path))
        out.set(key, { path, machineId });
    }
    return [...out.values()];
  }, [sessions, workspaceLatestActiveByAgent, place, here]);
}

export function useWorkspaces(query: PaletteQuery, actions: ShellActions) {
  const folders = useFolders(query.place);
  const { machineLabels, loading } = useSessions();
  const { currentProject } = useProject();
  // The folders are those of the loaded conversations.
  const pending = loading && inPlaceProject(query.place, currentProject?.projectId ?? null);
  const text = query.text;
  return useMemo(
    () => ({
      items: matchItems(
        folders.map((f): PaletteItem => ({
          id: `folder:${f.machineId ?? ""}:${f.path}`,
          title: workspaceLabel(f.path),
          detail:
            f.machineId === null
              ? f.path
              : `${machineLabels.get(f.machineId) ?? f.machineId}: ${f.path}`,
          detailFinds: false,
          icon: FOLDER_MARK,
          run: () => actions.chatInFolder(f.path, f.machineId),
          secondary: {
            label: S.commandPalette.showConversations,
            run: () => openPalette({ scope: "conversations", query: workspaceLabel(f.path) }),
          },
        })),
        text,
      ),
      pending,
    }),
    [folders, machineLabels, text, actions, pending],
  );
}

/** How many of the most recent folders a file search walks, and the rows it keeps from each. */
const FILE_FOLDERS = 3;
const FILES_KEPT = 20;

export function useFiles(query: PaletteQuery, actions: ShellActions): PaletteSourceResult {
  const folders = useFolders(query.place);
  const { currentProject } = useProject();
  const { sessionVia } = useAuth();
  const projectId = currentProject?.projectId ?? null;
  const text = query.text;
  const searched = folders.slice(0, FILE_FOLDERS);
  // On All the count is of what was found; on the files' own tab it says there may be more.
  const unsearched = query.tab === "workspaces" && folders.length > FILE_FOLDERS;
  // A name search walks a folder on disk: it waits for two characters, so one letter walks nothing.
  const key =
    query.ready && projectId !== null && text.length >= 2 && searched.length > 0
      ? `${projectId}\n${searched.map((f) => `${f.machineId ?? ""}:${f.path}`).join("\n")}\n${text}`
      : null;
  const fetched = usePaletteFetch(key, async (signal) => {
    let whole = true;
    const answers = await Promise.allSettled(
      searched.map(async (f) => {
        const dir = { projectId: projectId!, workspace: f.path, machineId: f.machineId };
        const res = await api.searchWorkspaceDirFiles(dir, text, signal);
        const files = res.hits.filter((hit) => hit.kind === "file");
        if (res.truncated) whole = false;
        return files.map((hit) => ({ dir, path: hit.path }));
      }),
    );
    return {
      files: answers.flatMap((a) => (a.status === "fulfilled" ? a.value.slice(0, FILES_KEPT) : [])),
      total: answers.reduce((n, a) => n + (a.status === "fulfilled" ? a.value.length : 0), 0),
      whole: whole && answers.every((a) => a.status === "fulfilled"),
      failed: answers.some(unanswered),
    };
  });
  const { retry } = fetched;
  const failed = fetched.failed || (fetched.current && fetched.data?.failed === true);
  return useMemo(() => {
    if (key === null) return { items: [] };
    const items = (fetched.data?.files ?? []).map(({ dir, path }): PaletteItem => {
      const name = path.split("/").pop() ?? path;
      // The desktop window can show the file in its folder on this computer; a browser tab opens it.
      const reveal = sessionVia === "desktop" && dir.machineId === null;
      return {
        id: `file:${dir.machineId ?? ""}:${dir.workspace}:${path}`,
        title: name,
        detail: `${workspaceLabel(dir.workspace)}/${path}`,
        detailFinds: false,
        icon: FILE_MARK,
        run: () => {
          if (reveal) void api.revealWorkspaceDirFile(dir, path).catch(() => undefined);
          else window.open(api.workspaceDirFileUrl(dir, path), "_blank", "noopener");
        },
        secondary: {
          label: S.commandPalette.newChatHere,
          run: () => actions.chatInFolder(dir.workspace, dir.machineId),
        },
      };
    });
    const kept = matchItems(items, text);
    const { current, data } = fetched;
    return {
      ...(failed ? { retry } : {}),
      items: kept,
      pending: fetched.pending,
      ...(current && data !== null ? { total: Math.max(kept.length, data.total) } : {}),
      // The folders further back are not walked, nor is a large one to its end.
      more: !current || data?.whole !== true || unsearched,
    };
  }, [
    key,
    fetched.data,
    fetched.pending,
    fetched.current,
    failed,
    retry,
    sessionVia,
    text,
    actions,
    unsearched,
  ]);
}
