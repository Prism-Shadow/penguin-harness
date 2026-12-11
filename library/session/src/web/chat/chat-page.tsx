import { useEffect } from "react";
import { Skeleton } from "@prismshadow/penguin-kit";
import { publishPageAgent, usePaneFocus } from "@prismshadow/penguin-web/internal";

import { useChatController } from "./session/use-chat-controller";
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
  });
  return (
    // The chat column is the page: the kit's canvas (`bg-background`), so the transcript's
    // sticky rows, painted in the same token, sit on it without a seam. Marked as the canvas
    // surface, so the shell's wallpaper rules clear it and an image shows behind the page.
    <div data-wallpaper-surface="canvas" className="flex h-full flex-col bg-background">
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
            {renderMainChatBody(view, renderMainChatToolbar(view))}
          </VoiceScope>
        </div>
      </div>
      {renderMainChatDialogs(view)}
    </div>
  );
}
