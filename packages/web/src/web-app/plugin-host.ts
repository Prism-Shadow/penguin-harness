/**
 * The Web App's implementations, handed to the face plugin web halves import
 * (`@prismshadow/penguin-web-plugin`). Imported for its effect: by the composition root before
 * the module tree boots (web-root.ts), and by a test that drives a plugin web half's calls. It
 * sits in the frame's module, which may reach a feature through its index (the dock's
 * operations); the libraries may not.
 *
 * Everything handed over is the app's own module — the same `apiFetch`, the same toast, the same
 * dock store — so a plugin's request goes through this app's transport, and a suite's socket
 * stand-in or the gallery's network swap catches it like any of the app's.
 */
import { useCallback, useMemo } from "react";
import { webLocale } from "@prismshadow/penguin-web-plugin";
import type { CurrentProject } from "@prismshadow/penguin-web-plugin";
import { provideWebHost } from "@prismshadow/penguin-web-plugin/host";
import { ApiError, apiFetch } from "../api/client";
import { subscribeUserEvents } from "../lib/amsp/user-events";
import { revealDownload, retryDownload, startDownload, useDownload } from "../lib/downloads";
import { apiErrorText } from "../lib/api-error";
import { failureNode, failureOf } from "../lib/failure";
import {
  formatBytes,
  formatDateTime,
  formatMoney,
  formatRelativeLong,
  formatRelativeShort,
} from "../lib/format";
import { useTheme } from "../state/theme";
import { requestAiChat } from "@prismshadow/penguin-web/internal";
import { requestModelSetup } from "../lib/default-models-request";
import { usePageCorner } from "../lib/page-corner";
import { useProject } from "../state/project";
import { requestSettingsPage } from "../lib/settings-request";
import { toastApiError } from "../lib/toast-api-error";
import { toneDot, toneInk, toneSurface } from "../lib/tone";
import { currentDockScope, isTabShown, openPanel } from "@prismshadow/penguin-library-session/web";
import { isOpenPageDrag } from "../lib/page-layout";
import { navigateApp } from "./page-transitions";

/** Money as the app shows it, in the currency the viewer chose: a change of currency re-renders the caller. */
function useFormatMoney(): (usd: number) => string {
  const { currency } = useTheme();
  return useCallback((usd: number) => formatMoney(usd, currency), [currency]);
}

/** The Project on screen; the same object until it, or the viewer's role in it, changes. */
function useCurrentProject(): CurrentProject | null {
  const { currentProject } = useProject();
  const projectId = currentProject?.projectId;
  const role = currentProject?.role;
  return useMemo(
    () => (projectId === undefined || role === undefined ? null : { projectId, role }),
    [projectId, role],
  );
}

provideWebHost({
  ApiError,
  apiFetch,
  apiErrorText,
  failureOf,
  failureNode,
  toastApiError,
  requestSettings: requestSettingsPage,
  navigate: navigateApp,
  openChat: (request) => requestAiChat({ ...request, composerModes: request.composerModes ?? [] }),
  openModelSetup: requestModelSetup,
  useCurrentProject,
  usePageCorner,
  openPanel,
  isTabShown,
  currentDockScope,
  isOpenPageDrag,
  formatDateTime,
  // In the language on screen, which the face is told of with every dictionary switch.
  formatRelativeShort: (iso) => formatRelativeShort(iso, webLocale()),
  formatRelativeLong: (iso) => formatRelativeLong(iso, webLocale()),
  formatBytes,
  useFormatMoney,
  subscribeUserEvents,
  // The one downloader and its list: a plugin's download is listed in the panel like any other.
  startDownload,
  useDownload,
  retryDownload,
  revealDownload,
  toneInk,
  toneSurface,
  toneDot,
});
