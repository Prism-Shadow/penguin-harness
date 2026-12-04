import { ICONS } from "@prismshadow/penguin-ui";
import { S } from "../../lib/strings";
import { machineForSession } from "../../lib/session-machines";
import { useChatSession } from "../../lib/chat-session";
import { isBrowserOffered, subscribeBrowser } from "./browser-store";
import { BuiltinBrowserPanel } from "./browser-panel";

/**
 * The browser of the server the conversation's Workspace lives on, found the way the Files
 * panel finds its machine: a Session's from where it lives, a draft's from the folder picked in
 * the composer. This server's wherever neither names a machine.
 */
function BrowserPanelBody({ active }: { active: boolean }) {
  const { selected, draftWorkspace } = useChatSession();
  const server =
    selected !== null ? machineForSession(selected.sessionId) : (draftWorkspace?.machineId ?? null);
  return <BuiltinBrowserPanel active={active} server={server} />;
}

export const mainPanelDefinition = {
  id: "builtin-browser",
  label: () => S.builtinBrowser.panelTitle,
  glyph: ICONS.globe,
  order: 70,
  offered: isBrowserOffered,
  subscribeOffered: subscribeBrowser,
  Body: BrowserPanelBody,
};
