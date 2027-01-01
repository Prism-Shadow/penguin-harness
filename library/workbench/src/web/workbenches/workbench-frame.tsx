/**
 * One workbench page in an iframe served from the workbench's own `ui/` folder: what an App
 * Center window holds (library/workbench/src/web/app-center/app-center-window.tsx) and what the full page shows
 * (workbench-app-page.tsx). The frame is the page alone; the window's title bar and the full
 * page's exit carry the actions around it, and the Agent's settings row keeps reload, history and
 * removal.
 *
 * The page is a separate document, so the app's theme, accent, fonts and text size are copied
 * into it (lib/workbench-theme.ts) on load and on every change, and it stays invisible until they
 * are on it: no white flash in a dark app. Its keys reach the app too, so the palette still
 * answers from inside it. A page may ask to fill the app (`parent.postMessage({ type:
 * "penguin:fill-app" }, "*")`, only from this frame): the host that can do that passes
 * `onFillApp`. The page SDK's chat model requests are answered for this frame alone
 * (workbench-model-picker.tsx), and a page that opts in (`pointerLock`) may capture the mouse.
 * The iframe keys on the page's `uiRev`, so an Agent editing its pages sees them reload.
 *
 * Its root carries the interface language and the current Project as a contributed page's does
 * (lib/frame-context.ts), and it keeps a location of its own the same way (lib/frame-location.ts):
 * the host that shows it passes where it wants the page (`at`, the `src` fragment at first) and
 * hears the page's `penguin:location` and `penguin:navigate`. A page that posts neither is shown
 * as it always was. Its sound counts for its app, and its app's mute reaches it
 * (lib/frame-audio.ts).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  api,
  formatMoney,
  subscribeUserEvents,
  forwardFrameKeys,
  PAGE_FRAME_SANDBOX,
  readDocumentTheme,
  themeWorkbenchFrame,
  FILL_APP_MESSAGE,
  workbenchUiUrl,
  type WorkbenchTab,
  documentLangFor,
  useLocale,
  useTheme,
  stampFrameContext,
  useFrameLocation,
  type FrameLocation,
  locatedAppKey,
  useFrameAudio,
} from "@prismshadow/penguin-web/internal";
import { WorkbenchModelPicker } from "./workbench-model-picker";

/** How long a page that never finishes loading stays hidden before it is shown as it is. */
const FRAME_REVEAL_TIMEOUT_MS = 4000;

interface FrameProps extends FrameLocation {
  projectId: string;
  agentId: string;
  tab: WorkbenchTab;
  /** The page asked to fill the app; absent where it already does (the full page). */
  onFillApp?: () => void;
  /** A standalone page cannot keep its editor mounted while navigating to a conversation. */
  sessionTarget?: "_blank";
}

export function WorkbenchFrame({
  projectId,
  agentId,
  tab,
  onFillApp,
  sessionTarget,
  ...location
}: FrameProps) {
  const { dark, appliedTheme, accent, textSize, fontLatin, fontCjk, currency } = useTheme();
  const lang = documentLangFor(useLocale().locale);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const src = useFrameLocation(frameRef, workbenchUiUrl(tab), location);
  // The page says whether it sounds and hears the app's mute (lib/frame-audio.ts).
  useFrameAudio(frameRef, projectId, locatedAppKey(agentId, tab.workbenchId, tab.machineId));

  // The app's dark class, theme, accent, fonts and root font size stop at the frame, so they are
  // copied in on load and on every appearance change, with the language and the Project. Past the
  // commit, because the provider that stamps them on the app's own document is an ancestor and its
  // effect runs after this one's.
  const context = useRef({ lang, projectId });
  context.current = { lang, projectId };
  const applyTheme = useCallback(() => {
    themeWorkbenchFrame(frameRef.current, readDocumentTheme(document));
    stampFrameContext(frameRef.current, context.current);
  }, []);
  useEffect(() => {
    const id = requestAnimationFrame(applyTheme);
    return () => cancelAnimationFrame(id);
  }, [
    applyTheme,
    dark,
    appliedTheme,
    accent,
    textSize,
    fontLatin,
    fontCjk,
    lang,
    projectId,
    tab.uiRev,
  ]);

  // Until it has loaded and been themed the page paints the browser's white canvas, then its own
  // unstyled markup: it stays invisible over the app's background until the theme is on it, and
  // fades in. The timer is for a page that never fires `load` (a hung subresource): it is shown
  // anyway rather than hidden forever.
  const frameKey = `${tab.tabId}@${tab.uiRev}`;
  const [shownKey, setShownKey] = useState<string | null>(null);
  const [link, setLink] = useState<{ sessionId: string; port: MessagePort } | null>(null);
  const detachKeys = useRef<() => void>(() => undefined);
  useEffect(() => () => detachKeys.current(), []);
  const onFrameLoad = useCallback(() => {
    applyTheme();
    // The page's keys reach the app too, so the palette still answers after focus moves into it.
    detachKeys.current();
    detachKeys.current = forwardFrameKeys(frameRef.current);
    setLink(null);
    setShownKey(frameKey);
  }, [applyTheme, frameKey]);
  useEffect(() => {
    const id = setTimeout(() => setShownKey(frameKey), FRAME_REVEAL_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, [frameKey]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frameRef.current?.contentWindow) return;
      if (e.data?.type === FILL_APP_MESSAGE) onFillApp?.();
      if (e.origin !== window.location.origin || e.data?.type !== "penguin:session-link") return;
      const port = e.ports[0];
      if (port && typeof e.data.sessionId === "string")
        setLink({ sessionId: e.data.sessionId, port });
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [onFillApp]);

  // A page names its selected Session. Other windows can keep using it too, even when
  // nothing on this page changes. Reconcile on idle without following its transcript.
  useEffect(() => {
    if (!link) return;
    const { sessionId, port } = link;
    const machine = tab.machineId;
    let read = 0;
    const load = async () => {
      // The same app can run on another Agent. Check the selection before reading its cost.
      const { session } = await api.getSession(sessionId, machine);
      if (session.projectId !== projectId || session.agentId !== agentId) return null;
      const { usage } = await api
        .getSessionUsage(projectId, sessionId, machine)
        .catch(() => ({ usage: null }));
      const scope = new URLSearchParams({ project: projectId, machine: machine ?? "" });
      return {
        to: "/chat/" + encodeURIComponent(sessionId) + "?" + scope,
        target: sessionTarget,
        archived: session.archived,
        cost: usage?.cost == null ? null : formatMoney(usage.cost, currency),
        hasUncosted: usage?.hasUncosted ?? false,
      };
    };
    const refresh = async () => {
      const version = ++read;
      const value = await load().catch(() => null);
      if (read === version) port.postMessage(value);
    };
    port.onmessage = () => setLink((active) => (active === link ? null : active));
    const unsubscribe = subscribeUserEvents(
      (event) => {
        if ((event.type === "machine_event" ? event.machineId : null) !== machine) return;
        const ev = event.type === "machine_event" ? event.event : event;
        if (ev.type === "resync_required") void refresh();
        if (
          (ev.type === "session_archived" ||
            ev.type === "session_deleted" ||
            (ev.type === "session_state" && ev.state === "idle")) &&
          ev.projectId === projectId &&
          ev.sessionId === sessionId
        )
          void refresh();
      },
      machine === null ? undefined : refresh,
    );
    void refresh();
    return () => {
      ++read;
      port.onmessage = null;
      unsubscribe();
    };
  }, [link, projectId, agentId, tab.machineId, currency, sessionTarget]);

  return (
    // No fill of its own: the page sits on the surface its host shows through (the window's
    // canvas, a wallpaper).
    <div className="flex h-full min-h-0 flex-col">
      <iframe
        key={frameKey}
        ref={frameRef}
        onLoad={onFrameLoad}
        title={tab.title}
        src={src}
        className={`min-h-0 flex-1 border-0 transition-opacity duration-150 motion-reduce:transition-none ${
          shownKey === frameKey ? "opacity-100" : "opacity-0"
        }`}
        sandbox={
          tab.pointerLock === true ? PAGE_FRAME_SANDBOX + " allow-pointer-lock" : PAGE_FRAME_SANDBOX
        }
      />
      <WorkbenchModelPicker
        key={`model-picker/${frameKey}`}
        frame={frameRef}
        agentId={agentId}
        projectId={projectId}
        machineId={tab.machineId}
      />
    </div>
  );
}
