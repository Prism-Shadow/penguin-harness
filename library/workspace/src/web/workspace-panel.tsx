/**
 * The Files panel (`DockModule.panels`, kind `workspace`): the open conversation's Workspace.
 * The draft's panel browses the folder picked in the composer, addressed by the directory itself;
 * a temporary Workspace has none yet. Not keyed by Session: the browser re-binds through its
 * props, and its own handled-once request guard is what the conversation-switch e2e covers — so
 * both branches below render the same element, which carries over from draft to conversation.
 */
import { DraftPanelEmpty, useChatSession, S } from "@prismshadow/penguin-web/internal";
import { filesApi, filesScopeKey } from "@prismshadow/penguin-web/internal";
import { useFilePreview } from "@prismshadow/penguin-library-workbench/web";
import { WorkspaceBrowser } from "./workspace-browser";

export function WorkspacePanel({ active }: { active: boolean }) {
  const {
    projectId,
    selected,
    draft,
    draftWorkspace,
    fileOpenRequest,
    settledTurnSignal,
    addComposerReference,
  } = useChatSession();
  const pages = useSessionPreview(selected);
  if (!selected && draft && projectId) {
    return draftWorkspace !== null ? (
      <WorkspaceBrowser
        scope={{
          kind: "workspace",
          projectId,
          workspace: draftWorkspace.path,
          machineId: draftWorkspace.machineId,
        }}
        active={active}
        onAddReference={addComposerReference}
      />
    ) : (
      <DraftPanelEmpty description={S.files.draftTemporary} />
    );
  }
  if (!selected) return <DraftPanelEmpty />;
  return (
    <WorkspaceBrowser
      scope={{ kind: "session", sessionId: selected.sessionId }}
      pages={pages}
      workspacePath={selected.workspace}
      openRequest={fileOpenRequest}
      active={active}
      reloadSignal={settledTurnSignal}
      onAddReference={addComposerReference}
    />
  );
}

export function useSessionPreview(
  selected: ReturnType<typeof useChatSession>["selected"],
  machineId?: string | null,
) {
  const scope = selected ? { kind: "session" as const, sessionId: selected.sessionId, machineId } : null;
  const files = scope && filesApi(scope);
  return useFilePreview(
    selected && files?.isolatablePreviews ? selected : undefined,
    files?.machineId ?? null,
    scope ? filesScopeKey(scope) : "",
    (path) => files!.fileUrl(path),
  );
}
