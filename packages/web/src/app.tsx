/**
 * App root component: WebUiStateTree -> ClipboardWriter -> CodeHighlighter -> Locale -> Theme -> Background -> Auth -> LocaleScope ->
 * the shell's root (the router, from the booted module tree — see web-root.ts) provider
 * composition, with the app-wide overlays (toasts, tooltips, the unsaved-changes prompt)
 * beside the router. The shared UI package's copy controls get the app's clipboard
 * writer, and every code surface of the package gets the app's worker-backed code highlighter
 * (lib/highlight/code-highlight.ts).
 * WebUiStateTreeProvider (the L1 UI state tree, packages/web-plugin/src/state-tree) sits
 * outermost: the tree owns nothing yet but receives the mirrors — the auth context's identity
 * and host capabilities (state/web-ui-tree.tsx's bridge, inside AuthProvider) and the router's
 * URL (its navigation mirror, inside the router) — while every existing context keeps working
 * unchanged; PR-W2 migrates their consumers onto the tree.
 * LocaleScope (a remount boundary) sits inside AuthProvider: switching language rebuilds the UI tree without
 * re-fetching auth, avoiding a full-screen white flash from RequireAuth briefly seeing user=undefined.
 * Also installs the app-wide file-drop guard: a file dropped outside the chat area — the only
 * region that claims file drags (features/chat/drop-zone.tsx) — must not trigger the browser's
 * default navigate-to-file, which would silently replace the running app and any unsent draft.
 * The guard is deliberately silent: no overlay, no attachment, no toast. It does not make a
 * drop on the sidebar do something; it makes it do nothing.
 * In the desktop shell's window the window's own buttons sit beside the router too
 * (`WindowChrome`), so every page has them and no crashed route can take them away.
 */
import { useEffect, useState, type ComponentType } from "react";

import {
  ClipboardWriterProvider,
  CodeHighlighterProvider,
  CrashBoundary,
  ProgressToasts,
  ReportHost,
  Toaster,
  TooltipLayer,
} from "@prismshadow/penguin-ui";
import { WebUiStateTreeProvider } from "@prismshadow/penguin-web-plugin/state-tree";
import { LocaleProvider, LocaleScope } from "./state/locale";
import { ThemeProvider } from "./state/theme";
import { BackgroundProvider } from "./state/background";
import { AuthProvider } from "./state/auth";
import { navigationFromPathname, WebUiIdentityBridge } from "./state/web-ui-tree";
import type { AppRouterProps } from "./web-app/router";
import { UnsavedPrompt } from "./lib/unsaved/unsaved-prompt";
import { RescuePalette } from "./rescue/palette";
import { SafeModeMarker } from "./rescue/safe-mode-marker";
import { ErrorBoundary } from "./rescue/error-boundary";
import { RescuePanel } from "./rescue/rescue-panel";
import { writeClipboard } from "./lib/clipboard";
import { ReportEnvironmentSync } from "./lib/report-environment";
import { guardWindowDragOver, guardWindowDrop } from "./lib/file-drop";
import { highlightCode } from "./lib/highlight/code-highlight";
import { WindowChrome } from "./web-app/window-chrome";

/**
 * `Root`: the shell's root component, which `bootWeb()` returns. `initialPath`: mount the app on
 * an in-memory router opened at that path instead of the browser's address bar (see AppRouter)
 * — for a host document that frames the app.
 */
export function App({
  Root,
  initialPath,
}: {
  Root: ComponentType<AppRouterProps>;
  initialPath?: string;
}) {
  // The guard reads `defaultPrevented` rather than assuming it runs last: the chat area's
  // drop zone is a window listener too, so the two fire in registration order. Both orders
  // converge — whichever runs second either finds the drag already claimed and bails, or
  // upgrades the no-drop cursor to copy (see lib/file-drop.ts).
  useEffect(() => {
    window.addEventListener("dragover", guardWindowDragOver);
    window.addEventListener("drop", guardWindowDrop);
    return () => {
      window.removeEventListener("dragover", guardWindowDragOver);
      window.removeEventListener("drop", guardWindowDrop);
    };
  }, []);
  const [initialNavigation] = useState(() =>
    navigationFromPathname(
      initialPath ?? (typeof window !== "undefined" ? window.location.pathname : "/"),
    ),
  );
  return (
    <WebUiStateTreeProvider initialNavigation={initialNavigation}>
      <ClipboardWriterProvider write={writeClipboard}>
        <CodeHighlighterProvider highlight={highlightCode}>
          <LocaleProvider>
            <ThemeProvider>
              <BackgroundProvider>
                <AuthProvider>
                  <LocaleScope>
                    {/* The L1 tree's identity and host mirrors; write-only (state/web-ui-tree.tsx). */}
                    <WebUiIdentityBridge />
                    {/* What every problem report knows of where it ran. */}
                    <ReportEnvironmentSync />
                    {/* The rescue boundary renders the rescue panel (safe mode, reload) first;
                        CrashBoundary is the last line against a blank window if even the rescue
                        panel crashes. */}
                    <CrashBoundary className="h-dvh">
                      <ErrorBoundary fallback={(error) => <RescuePanel error={error} />}>
                        <Root {...(initialPath === undefined ? {} : { initialPath })} />
                      </ErrorBoundary>
                    </CrashBoundary>
                    <ErrorBoundary fallback={() => null}>
                      <SafeModeMarker />
                    </ErrorBoundary>
                    {/* The workbench palette's full-page exit (open the rescue panel over
                        everything): mounted at the root, outside the page tree, so it works on
                        every route and survives the page that opened the workbench going away. */}
                    <ErrorBoundary fallback={() => null}>
                      <RescuePalette />
                    </ErrorBoundary>
                    {/* Top toast overlay: portaled to body on the `toast` layer, above dialogs, shared site-wide. */}
                    <Toaster />
                    {/* The problem report opened from a toast, a notice or a crash: one dialog. */}
                    <ReportHost />
                    {/* Long operations' progress cards, bottom right (an Agent's files being removed). */}
                    <ProgressToasts />
                    {/* The one "discard unsaved changes?" prompt every leave asks through, and the
                      unload guard while a form is dirty. Inside LocaleScope, so it reads the
                      dictionary of the language on screen. */}
                    <UnsavedPrompt />
                    {/* The hover hints of every `data-tooltip` element: one listener set, one panel. */}
                    <TooltipLayer />
                    {/* The desktop window's buttons and its band's height; nothing in a browser. */}
                    <WindowChrome />
                  </LocaleScope>
                </AuthProvider>
              </BackgroundProvider>
            </ThemeProvider>
          </LocaleProvider>
        </CodeHighlighterProvider>
      </ClipboardWriterProvider>
    </WebUiStateTreeProvider>
  );
}
