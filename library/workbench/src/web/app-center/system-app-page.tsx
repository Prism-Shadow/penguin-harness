/**
 * A system app that opens in the App Center's window, as the whole app: its full screen,
 * `/app/:projectId/system_agent/:appKey[?at=<location inside it>]`, the counterpart of an Agent
 * workbench's full page and, like it, outside the app shell. The same page's document fills the
 * window, in the frame every contributed page uses (lib/page-frame.tsx), with no window around it.
 *
 * - It starts at `at`, and the page's own moves replace `at` in this address, so a reload comes
 *   back to the same place.
 * - The floating exit ball and the command palette's "Exit full page" go back to the app's window
 *   at the place the page is now. A link inside the page (`penguin:navigate`) goes where it says.
 * - Until the server's pages have arrived the page says it is opening; a key that names no such
 *   app here (safe mode has none, or the viewer may not see it) says so, and the exit still leads
 *   to the App Center.
 */
import { useMemo } from "react";
import { useNavigate, useParams } from "react-router";
import type { PaletteAction } from "@prismshadow/penguin-ui";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  Spinner,
} from "@prismshadow/penguin-kit";
import { AppWindowIcon } from "lucide-react";
import {
  windowAddress,
  useFullPageFrameAddress,
  PageFrame,
  usePaletteActions,
  useShortcutLabel,
  localizedText,
  S,
  systemAppKey,
  useSystemApps,
  useDocumentTitle,
  useWebAppPagesPending,
  useLocale,
  rememberProject,
} from "@prismshadow/penguin-web/internal";
import { WorkbenchExitBall } from "../workbenches";

export function SystemAppPage() {
  const params = useParams();
  const projectId = params["projectId"] ?? "";
  const appKey = params["appKey"] ?? "";
  const navigate = useNavigate();
  const { locale } = useLocale();
  const pending = useWebAppPagesPending();
  const app = useSystemApps().find((one) => one.key === appKey && one.frame !== undefined);
  const title = app === undefined ? null : localizedText(locale, app.title, app.titleZh);
  useDocumentTitle(title);

  const { at, onLocation, onNavigate, place } = useFullPageFrameAddress();

  const exit = useMemo<PaletteAction[]>(
    () => [
      {
        id: "exit-full-page",
        label: S.appCenter.exitToWindow,
        keywords: ["exit", "leave", "full page", "app", "window"],
        run: () => {
          rememberProject(projectId);
          void navigate(windowAddress(systemAppKey(appKey), place()));
        },
      },
    ],
    [navigate, projectId, appKey, place],
  );
  usePaletteActions(exit);
  const paletteShortcut = useShortcutLabel("palette.toggle");

  return (
    // A window of its own (`isolate`), as an Agent workbench's full page is; the theme's canvas,
    // or the reader's wallpaper, shows through a page that paints no background of its own.
    <div
      data-wallpaper-surface="canvas"
      className="relative isolate h-full w-full bg-background pt-(--window-band-height,0px)"
    >
      {/* The page's heading is the app's name; what the app draws is inside its frame. */}
      {title !== null && <h1 className="sr-only">{title}</h1>}
      {app?.frame !== undefined && title !== null ? (
        <PageFrame
          src={app.frame}
          title={title}
          projectId={projectId}
          appKey={systemAppKey(appKey)}
          at={at}
          onLocation={onLocation}
          onNavigate={onNavigate}
        />
      ) : (
        <Empty className="h-full">
          <EmptyHeader>
            <EmptyMedia variant="icon">{pending ? <Spinner /> : <AppWindowIcon />}</EmptyMedia>
            <EmptyDescription role="status">
              {pending ? S.workbenches.loadingPage : S.workbenches.noSuchPage}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <p className="text-sm text-muted-foreground">
              {S.workbenches.exitHint(paletteShortcut)}
            </p>
          </EmptyContent>
        </Empty>
      )}
      <WorkbenchExitBall label={S.workbenches.exitFullPageButton} onExit={() => exit[0]!.run()} />
    </div>
  );
}
