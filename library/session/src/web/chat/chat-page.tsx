import { useEffect } from "react";
import { AppWindow, Skeleton, WallpaperSurface, WindowStack } from "@prismshadow/penguin-ui";
import {
  ListFailedState,
  NoProjectState,
  publishPageAgent,
  usePaneFocus,
  useProject,
} from "@prismshadow/penguin-web/internal";

import { useChatController } from "./session/use-chat-controller";
import { createMainChatView } from "./body/main-chat-view";
import { renderMainChatToolbar } from "./toolbar/main-chat-toolbar";
import { SessionUiStateProvider } from "./session-ui-state";
import { VoiceScope } from "./voice/voice-scope";
import { renderMainChatBody } from "./body/main-chat-body";
import { renderMainChatDialogs } from "./session/main-chat-dialogs";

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
  // No Project at all is an answer, not a wait: the page says so and offers to create one.
  if (noProjects) return <NoProjectState />;
  if (!projectId || (!controller.draft && !pageAgentId)) {
    // Without the lists nobody knows which conversation was last, nor whose a named one is that
    // isn't there; one still being looked for is waited for.
    const looking =
      controller.routeSessionPending &&
      !controller.routeSessionOffline &&
      controller.probeUnanswered === null;
    if (controller.listFailure !== null && !looking)
      return <ListFailedState failure={controller.listFailure} />;
    return (
      <div className="p-6">
        <Skeleton className="h-6 w-64" />
      </div>
    );
  }
  const view = createMainChatView({
    ...controller,
    projectId,
    pageAgentId,
  });
  return (
    // bg-canvas: the chat column is the page, so it takes the theme's page colour — white and
    // gray-950 in Primer, exactly what it painted before; paper in Console, the sheet in Frost —
    // and the transcript's sticky rows, painted in the same token, sit on it without a seam.
    <WallpaperSurface className="flex h-full flex-col bg-canvas">
      <WindowStack>
        {/* The Chat window, the page's only one: its own stacking context, so a dock lifted to
            fullscreen and its handles order among themselves. data-dock-host: the docks' edge
            bands, drop preview and the bottom dock's height ratio all measure it
            (dock-drag.tsx / dock-panel.tsx). */}
        <AppWindow shown data-dock-host>
          <VoiceScope
            projectId={projectId}
            server={pageMachineId}
            sessionId={controller.draft ? undefined : controller.selected?.sessionId}
            active={focused}
          >
            <SessionUiStateProvider
              scopeKey={controller.uiScopeKey}
              sessionId={
                controller.draft
                  ? null
                  : (controller.selected?.sessionId ?? controller.routeSessionId)
              }
            >
              {renderMainChatBody(view, renderMainChatToolbar(view))}
            </SessionUiStateProvider>
          </VoiceScope>
        </AppWindow>
      </WindowStack>
      {renderMainChatDialogs(view)}
    </WallpaperSurface>
  );
}
