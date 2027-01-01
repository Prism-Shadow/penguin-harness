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
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AppWindow, useWindowShown } from "@prismshadow/penguin-ui";
import {
  DraftsNav,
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
import { useAppPageTab } from "./use-app-page-tab";
import { WorkbenchPageStatus } from "./workbench-page-status";

/** How long a page that never finishes loading stays hidden before it is shown as it is. */
const FRAME_REVEAL_TIMEOUT_MS = 4000;

interface FrameProps extends FrameLocation {
  projectId: string;
  agentId: string;
  tab: WorkbenchTab;
  /** The page asked to fill the app; absent where it already does (the full page). */
  onFillApp?: () => void;
}

export function WorkbenchFrame(props: FrameProps) {
  const [outlet, setOutlet] = useState<HTMLElement | null>(null);
  return (
    <div className="relative h-full overflow-hidden">
      <WorkbenchDocument {...props} onOutlet={setOutlet} />
      {outlet && <WorkbenchViews outlet={outlet} parent={props} />}
    </div>
  );
}

// Only the outer document can offer places for other apps. Their documents are siblings in
// this host, never frames inside that document. Positions are clipped to the offering app.
function WorkbenchViews({ outlet, parent }: { outlet: HTMLElement; parent: FrameProps }) {
  const shown = useWindowShown();
  const [slots, setSlots] = useState<HTMLElement[]>([]);
  useLayoutEffect(() => {
    const read = () => {
      const selector = ":scope > [data-workbench-id][data-agent-id], [data-penguin-drafts]";
      const nodes = outlet.querySelectorAll<HTMLElement>(selector);
      setSlots(Array.from(nodes));
    };
    const observer = new MutationObserver(read);
    observer.observe(outlet, { childList: true });
    read();
    return () => observer.disconnect();
  }, [outlet]);
  return slots.map((slot) => {
    if (slot.hasAttribute("data-penguin-drafts")) {
      if (!shown || parent.tab.machineId !== null || !parent.onNavigate) return null;
      return createPortal(<DraftsNav projectId={parent.projectId} />, slot, parent.projectId);
    }
    return (
      <WorkbenchView
        key={locatedAppKey(slot.dataset.agentId!, slot.dataset.workbenchId!, parent.tab.machineId)}
        slot={slot}
        parent={parent}
      />
    );
  });
}

function WorkbenchView({ slot, parent }: { slot: HTMLElement; parent: FrameProps }) {
  const projectId = parent.projectId;
  const machineId = parent.tab.machineId ?? null;
  const agentId = slot.dataset.agentId!;
  const { tab, workbench, gone, off, failure } = useAppPageTab({
    projectId,
    machineId,
    agentId,
    workbenchId: slot.dataset.workbenchId!,
    tabKey: slot.dataset.tab,
    ownEvents: false,
  });
  const [box, setBox] = useState(() => slot.getBoundingClientRect());
  useLayoutEffect(() => {
    const measure = () => setBox(slot.getBoundingClientRect());
    const observer = new ResizeObserver(measure);
    observer.observe(slot);
    measure();
    return () => observer.disconnect();
  }, [slot]);
  const { left, top, width, height } = box;
  const shown = useWindowShown() && width > 0 && height > 0;
  return (
    <AppWindow shown={shown} style={{ left, top, width, height }}>
      {tab && !gone ? (
        <WorkbenchDocument
          projectId={projectId}
          agentId={agentId}
          tab={tab}
          onNavigate={shown ? parent.onNavigate : undefined}
        />
      ) : (
        <WorkbenchPageStatus
          projectId={projectId}
          agentId={agentId}
          machineId={machineId}
          workbench={workbench}
          loading={tab === undefined && failure === null}
          off={off}
          failure={failure}
        />
      )}
    </AppWindow>
  );
}

function WorkbenchDocument({
  projectId,
  agentId,
  tab,
  onFillApp,
  onOutlet,
  ...location
}: FrameProps & { onOutlet?: (root: HTMLElement | null) => void }) {
  const { dark, appliedTheme, accent, textSize, fontLatin, fontCjk } = useTheme();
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
  // Resuming a hidden page reconnects its effects without firing another iframe load.
  const detachKeys = useRef<() => void>(() => undefined);
  const listen = useCallback(() => {
    detachKeys.current();
    detachKeys.current = forwardFrameKeys(frameRef.current);
  }, []);
  useEffect(() => {
    listen();
    return () => detachKeys.current();
  }, [listen]);
  const onFrameLoad = useCallback(() => {
    applyTheme();
    listen();
    if (onOutlet) {
      const root =
        frameRef.current?.contentDocument?.querySelector<HTMLElement>("[data-penguin-views]");
      if (root) root.dataset.penguinViews = "ready";
      onOutlet(root ?? null);
    }
    setShownKey(frameKey);
  }, [applyTheme, frameKey, listen, onOutlet]);
  useEffect(() => {
    const id = setTimeout(() => setShownKey(frameKey), FRAME_REVEAL_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, [frameKey]);

  useEffect(() => {
    if (onFillApp === undefined) return;
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frameRef.current?.contentWindow) return;
      if ((e.data as { type?: unknown } | null)?.type === FILL_APP_MESSAGE) onFillApp();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [onFillApp]);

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
