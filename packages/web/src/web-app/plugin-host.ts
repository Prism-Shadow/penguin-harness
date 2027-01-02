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
import * as apiClient from "../api/client";
import * as userEvents from "../lib/amsp/user-events";
import * as downloads from "../lib/downloads";
import * as apiError from "../lib/api-error";
import * as failure from "../lib/failure";
import * as format from "../lib/format";
import * as themeState from "../state/theme";
import * as settingsRequest from "../lib/settings-request";
import * as toastApiErrorMod from "../lib/toast-api-error";
import * as tone from "../lib/tone";
import * as sessionWeb from "@prismshadow/penguin-library-session/web";
import * as pageLayout from "../lib/page-layout";
import * as pageTransitions from "./page-transitions";

/** Money as the app shows it, in the currency the viewer chose: a change of currency re-renders the caller. */
function useFormatMoney(): (usd: number) => string {
  const { currency } = themeState.useTheme();
  return useCallback((usd: number) => format.formatMoney(usd, currency), [currency]);
}

provideWebHost({
  get ApiError() {
    return apiClient.ApiError;
  },
  get apiFetch() {
    return apiClient.apiFetch;
  },
  get apiErrorText() {
    return apiError.apiErrorText;
  },
  get failureOf() {
    return failure.failureOf;
  },
  get failureNode() {
    return failure.failureNode;
  },
  get toastApiError() {
    return toastApiErrorMod.toastApiError;
  },
  get requestSettings() {
    return settingsRequest.requestSettingsPage;
  },
  get navigate() {
    return pageTransitions.navigateApp;
  },
  get openPanel() {
    return sessionWeb.openPanel;
  },
  get isTabShown() {
    return sessionWeb.isTabShown;
  },
  get currentDockScope() {
    return sessionWeb.currentDockScope;
  },
  get isOpenPageDrag() {
    return pageLayout.isOpenPageDrag;
  },
  get formatDateTime() {
    return format.formatDateTime;
  },
  // In the language on screen, which the face is told of with every dictionary switch.
  formatRelativeShort: (iso) => format.formatRelativeShort(iso, webLocale()),
  formatRelativeLong: (iso) => format.formatRelativeLong(iso, webLocale()),
  get formatBytes() {
    return format.formatBytes;
  },
  useFormatMoney,
  get subscribeUserEvents() {
    return userEvents.subscribeUserEvents;
  },
  // The one downloader and its list: a plugin's download is listed in the panel like any other.
  get startDownload() {
    return downloads.startDownload;
  },
  get useDownload() {
    return downloads.useDownload;
  },
  get retryDownload() {
    return downloads.retryDownload;
  },
  get revealDownload() {
    return downloads.revealDownload;
  },
  get toneInk() {
    return tone.toneInk;
  },
  get toneSurface() {
    return tone.toneSurface;
  },
  get toneDot() {
    return tone.toneDot;
  },
});
