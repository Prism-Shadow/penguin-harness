import { useEffect } from "react";
import { AppWindow, Skeleton, WallpaperSurface, WindowStack } from "@prismshadow/penguin-ui";
import {
  publishPageAgent,
  usePaneFocus,
} from "@prismshadow/penguin-web/internal";

import { useChatController } from "./session/use-chat-controller";
import { useSessionCover } from "./conversation-views";
import { createMainChatView } from "./body/main-chat-view";
import { renderMainChatToolbar } from "./toolbar/main-chat-toolbar";
import { VoiceScope } from "./voice/voice-scope";
import { renderMainChatBody } from "./body/main-chat-body";
import { renderMainChatDialogs } from "./session/main-chat-dialogs";

/** Composition only: one controller, original guard, exact main render fragments. */
export function ChatPage() {
  const focused = usePaneFocus();
  const controller = useChatController();
  const { projectId, pageAgentId, pageMachineId } = controller;
  // The conversation's machine out of reach: the contributed covers (ChatModule.sessionCovers)
  // read for it — every one of them, so a cover that stops applying between renders takes no
  // later cover's hooks with it (conversation-views.ts). The controller has already resolved
  // the machine (the routed host, or the Session's owner) — the same one the composer's notices
  // read for — so the page does not re-look it up in the sessions' owner map, which a hosted
  // conversation may not be in yet. A draft has no conversation: no cover applies to it.
  // The offline view's own cover, when there is one, goes first in the composer
  // (main-chat-view.ts).
  const coverMachineId = controller.draft ? null : pageMachineId;
  const sessionCover = useSessionCover(projectId, coverMachineId);
  // The sidebar's app list follows the Agent this page renders under, on the server it lives on:
  // a conversation on a machine runs that machine's copy (lib/page-agent.ts).
  useEffect(
    () =>
      focused && projectId && pageAgentId
        ? publishPageAgent({ projectId, agentId: pageAgentId, machineId: pageMachineId })
        : undefined,
    [focused, projectId, pageAgentId, pageMachineId],
  );
  if (!projectId || (!controller.draft && !pageAgentId)) {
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
    sessionCover,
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
            {renderMainChatBody(view, renderMainChatToolbar(view))}
          </VoiceScope>
        </AppWindow>
      </WindowStack>
      {renderMainChatDialogs(view)}
    </WallpaperSurface>
  );
}
