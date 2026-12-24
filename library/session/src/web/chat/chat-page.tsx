import { useEffect, useRef } from "react";
import { Skeleton } from "@prismshadow/penguin-kit";
import {
  ListFailedState,
  NoProjectState,
  publishPageAgent,
  usePageWorkspace,
  usePaneFocus,
  useProject,
} from "@prismshadow/penguin-web/internal";

import { useChatController } from "./session/use-chat-controller";
import { createMainChatView } from "./body/main-chat-view";
import { renderMainChatToolbar } from "./toolbar/main-chat-toolbar";
import { VoiceScope } from "./voice/voice-scope";
import { useSwapFade } from "./presence";
import { awaitsHistory, renderMainChatBody } from "./body/main-chat-body";
import { HistoryWait } from "./history-loading";
import { renderMainChatDialogs } from "./session/main-chat-dialogs";
import { SessionUiStateProvider } from "./session-ui-state";

/** Composition only: one controller, original guard, exact main render fragments. */
export function ChatPage() {
  const focused = usePaneFocus();
  const controller = useChatController();
  const { noProjects } = useProject();
  const { projectId, pageAgentId, pageMachineId } = controller;
  // The sidebar's app list follows the Agent this page renders under, on the server it lives on:
  // a conversation on a machine runs that machine's copy (lib/page-agent.ts).
  useEffect(
    () =>
      focused && projectId && pageAgentId
        ? publishPageAgent({ projectId, agentId: pageAgentId, machineId: pageMachineId })
        : undefined,
    [focused, projectId, pageAgentId, pageMachineId],
  );
  const ready = Boolean(projectId && (controller.draft || pageAgentId));
  // Without the lists nobody knows which conversation was last, nor whose a named one is that isn't
  // there; one still being looked for is waited for.
  const looking =
    controller.routeSessionPending &&
    !controller.routeSessionOffline &&
    controller.probeUnanswered === null;
  const listFailure = looking ? null : controller.listFailure;
  // Skeleton → page cross-fades in one box that stays (DESIGN.md §Motion): the page fades in
  // where the skeleton was.
  const boxRef = useRef<HTMLDivElement>(null);
  useSwapFade(boxRef, ready || listFailure !== null);
  // No Project at all is an answer, not a wait: the page says so and offers to create one.
  if (noProjects) return <NoProjectState />;
  return (
    <div ref={boxRef} className="h-full">
      {ready && projectId ? (
        <ChatPageBody controller={controller} projectId={projectId} focused={focused} />
      ) : listFailure !== null ? (
        <ListFailedState failure={listFailure} />
      ) : (
        <div className="p-6">
          <Skeleton className="h-6 w-64" />
        </div>
      )}
    </div>
  );
}

function ChatPageBody({
  controller,
  projectId,
  focused,
}: {
  controller: ReturnType<typeof useChatController>;
  projectId: string;
  focused: boolean;
}) {
  const workspace = usePageWorkspace();
  const uiScopeKey = workspace ? `${workspace.accountScope}:${workspace.scope}` : null;
  const uiSessionId = controller.draft
    ? null
    : (controller.selected?.sessionId ?? controller.routeSessionId);
  const { pageAgentId, pageMachineId } = controller;
  const view = createMainChatView({
    ...controller,
    projectId,
    pageAgentId,
  });
  return (
    <SessionUiStateProvider scopeKey={uiScopeKey} sessionId={uiSessionId}>
      {/* The chat column is the page: the kit's canvas (`bg-background`), so the transcript's
          sticky rows, painted in the same token, sit on it without a seam. Marked as the canvas
          surface, so the shell's rules clear it and the content card, or a wallpaper, shows behind
          the page. `data-page-top`: its header is the window's top row, not the shell's bar. */}
      <div
        data-wallpaper-surface="canvas"
        data-page-top=""
        className="flex h-full flex-col bg-background"
      >
        <div className="relative min-h-0 flex-1">
          {/* The Chat window, the page's only one: its own stacking context, so a dock lifted to
              fullscreen and its handles order among themselves. data-dock-host: the docks' edge
              bands, drop preview and the bottom dock's height ratio all measure it
              (dock-drag.tsx / dock-panel.tsx). */}
          <div data-window="" data-dock-host className="absolute inset-0 isolate flex flex-col">
            <VoiceScope
              projectId={projectId}
              server={pageMachineId}
              sessionId={controller.draft ? undefined : controller.selected?.sessionId}
              active={focused}
            >
              <HistoryWait waiting={awaitsHistory(view)}>
                {renderMainChatBody(view, renderMainChatToolbar(view))}
              </HistoryWait>
            </VoiceScope>
          </div>
        </div>
        {renderMainChatDialogs(view)}
      </div>
    </SessionUiStateProvider>
  );
}
