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
import { useCallback } from "react";
import { webLocale } from "@prismshadow/penguin-web-plugin";
import { provideWebHost } from "@prismshadow/penguin-web-plugin/host";
import { ApiError, apiFetch } from "../api/client";
import { subscribeUserEvents } from "../lib/amsp/user-events";
import { revealDownload, retryDownload, startDownload, useDownload } from "../lib/downloads";
import { apiErrorText } from "../lib/api-error";
import { failureNode, failureOf, failureWords } from "../lib/failure";
import {
  formatBytes,
  formatDateTime,
  formatMoney,
  formatRelativeLong,
  formatRelativeShort,
} from "../lib/format";
import { useTheme } from "../state/theme";
import { requestSettingsPage } from "../lib/settings-request";
import { toastApiError } from "../lib/toast-api-error";
import { inEditable } from "../lib/selection-copy";
import { writesText } from "../lib/shortcuts/plain-key";
import { toneDot, toneInk, toneSurface } from "../lib/tone";
import {
  currentDockScope,
  isTabShown,
  loadPinnedSessions,
  offerPanel,
  openPanel,
} from "@prismshadow/penguin-library-session/web";
import { isOpenPageDrag } from "../lib/page-layout";
import { navigateApp } from "./page-transitions";

/**
 * The last press, and the conversation it was made in. A press that brings another conversation is
 * used up by it, and text being typed asks for nothing: `navigator.userActivation` would count
 * both, and for five seconds.
 */
let press = { at: -Infinity, scope: "" };
const PRESS_ASKS_FOR_MS = 1000;
function notePress(event: Event) {
  const { target } = event;
  if (event instanceof KeyboardEvent && writesText(event))
    if (target instanceof Node && inEditable(target)) return;
  press = { at: performance.now(), scope: currentDockScope() };
}
if (typeof window !== "undefined")
  for (const kind of ["pointerdown", "pointerup", "click", "keydown", "submit", "drop"])
    window.addEventListener(kind, notePress, true);
const pressed = () =>
  performance.now() - press.at < PRESS_ASKS_FOR_MS && press.scope === currentDockScope();

/** Money as the app shows it, in the currency the viewer chose: a change of currency re-renders the caller. */
function useFormatMoney(): (usd: number) => string {
  const { currency } = useTheme();
  return useCallback((usd: number) => formatMoney(usd, currency), [currency]);
}

provideWebHost({
  ApiError,
  apiFetch,
  apiErrorText,
  failureOf,
  failureNode,
  failureWords,
  toastApiError,
  requestSettings: requestSettingsPage,
  navigate: navigateApp,
  // Only a press moves the sidebar, whatever a plugin asks for.
  openPanel: (kind, position, fallback) =>
    (pressed() ? openPanel : offerPanel)(kind, position, fallback),
  offerPanel,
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
  pinnedSessions: (projectId) => loadPinnedSessions(projectId),
  toneInk,
  toneSurface,
  toneDot,
});
