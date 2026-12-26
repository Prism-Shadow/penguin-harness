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
 * (lib/frame-audio.ts). A page that opts in (`titleRow`) says what stands on the window's top row
 * in place of its own header (lib/frame-title-row.tsx). A page that says it has unsaved words is
 * ended only after the app has asked (lib/frame-unsaved.ts), and an Agent's edit doesn't take them:
 * the page stays as it is, with a line at its foot that offers the new version, until the words are
 * saved or the person takes it.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { RefreshCwIcon } from "lucide-react";
import {
  AlertAction,
  AlertBanner,
  AlertDescription,
  Button,
  confirmDiscard,
} from "@prismshadow/penguin-kit";
import {
  forwardFrameKeys,
  letFramePrint,
  PAGE_FRAME_SANDBOX,
  readDocumentTheme,
  themeWorkbenchFrame,
  followAppearance,
  FILL_APP_MESSAGE,
  workbenchUiUrl,
  type WorkbenchTab,
  documentLangFor,
  useLocale,
  useWallpaper,
  useTheme,
  stampFrameContext,
  useFrameLocation,
  type FrameLocation,
  locatedAppKey,
  useFrameAudio,
  useFrameUnsaved,
  FrameTitleRow,
  S,
} from "@prismshadow/penguin-web/internal";
import { WorkbenchModelPicker } from "./workbench-model-picker";

/** How long a page that never finishes loading stays hidden before it is shown as it is. */
const FRAME_REVEAL_TIMEOUT_MS = 4000;

interface FrameProps extends FrameLocation {
  projectId: string;
  agentId: string;
  tab: WorkbenchTab;
  /** The app's name, until its page has said its title; the tab's may be another. */
  name?: string;
  /** The running app's tab, whose × and Reload ask first; absent on a full page. */
  guard?: string;
  /** The page asked to fill the app; absent where it already does (the full page). */
  onFillApp?: () => void;
}

export function WorkbenchFrame({
  projectId,
  agentId,
  tab: latest,
  name = latest.title,
  guard,
  onFillApp,
  ...location
}: FrameProps) {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  /** The page in the frame: the latest, but not over words that aren't saved. */
  const [tab, setTab] = useState(latest);
  const frameKey = `${tab.tabId}@${tab.uiRev}`;
  const unsaved = useFrameUnsaved(frameRef, frameKey, projectId, guard ?? null);
  const outdated = unsaved && tab.tabId === latest.tabId && tab.uiRev !== latest.uiRev;
  if (tab !== latest && !outdated) setTab(latest);
  const offered = useRef(latest);
  offered.current = latest;
  /** The line's button goes with the old page, so the new one gets the focus. */
  const focusPage = useRef(false);
  const takeLatest = async () => {
    if (!(await confirmDiscard())) return;
    focusPage.current = true;
    setTab(offered.current);
  };
  const {
    dark,
    appliedTheme,
    accent,
    textSize,
    fontLatin,
    fontCjk,
    fontMono,
    ownFonts,
    themePaint,
  } = useTheme();
  const wallpaper = useWallpaper() !== null;
  const lang = documentLangFor(useLocale().locale);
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
    themeWorkbenchFrame(frameRef.current, readDocumentTheme(document, wallpaper));
    stampFrameContext(frameRef.current, context.current);
  }, [wallpaper]);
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
    fontMono,
    ownFonts,
    themePaint,
    lang,
    projectId,
    tab.uiRev,
  ]);
  useLayoutEffect(() => followAppearance(frameRef.current, applyTheme), [applyTheme]);

  // Until it has loaded and been themed the page paints the browser's white canvas, then its own
  // unstyled markup: it stays invisible over the app's background until the theme is on it, and
  // fades in. The timer is for a page that never fires `load` (a hung subresource): it is shown
  // anyway rather than hidden forever.
  const [shownKey, setShownKey] = useState<string | null>(null);
  const [loads, setLoads] = useState(0);
  const detachKeys = useRef<() => void>(() => undefined);
  useEffect(() => () => detachKeys.current(), []);
  const onFrameLoad = useCallback(() => {
    applyTheme();
    // The page's keys reach the app too, so the palette still answers after focus moves into it.
    detachKeys.current();
    detachKeys.current = forwardFrameKeys(frameRef.current);
    letFramePrint(frameRef.current);
    setShownKey(frameKey);
    setLoads((n) => n + 1);
    if (focusPage.current) frameRef.current?.focus();
    focusPage.current = false;
  }, [applyTheme, frameKey]);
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

  // At the foot, so that nothing moves under the hand. On a full page the way out stands there
  // (exit-ball.tsx) and would lie on the button.
  const side = guard === undefined ? "top" : "bottom";
  const offer = outdated && (
    <AlertBanner side={side}>
      <RefreshCwIcon />
      <AlertDescription>{S.workbenches.newPageVersion}</AlertDescription>
      <AlertAction>
        <Button variant="outline" size="sm" onClick={() => void takeLatest()}>
          {S.workbenches.reload}
        </Button>
      </AlertAction>
    </AlertBanner>
  );

  return (
    // No fill of its own: the page sits on the surface its host shows through (the window's
    // canvas, a wallpaper).
    <div className="flex h-full min-h-0 flex-col">
      {tab.titleRow && <FrameTitleRow frame={frameRef} loads={loads} name={name} />}
      {side === "top" && offer}
      <iframe
        key={frameKey}
        ref={frameRef}
        onLoad={onFrameLoad}
        title={tab.title}
        src={src}
        className={`min-h-0 flex-1 border-0 transition-opacity motion-reduce:transition-none ${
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
      {side === "bottom" && offer}
    </div>
  );
}
