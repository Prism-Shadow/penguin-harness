/**
 * Everything the app does only for plugins built against `@prismshadow/penguin-ui`, the component
 * library it drew with before the kit. Such a plugin's screen gets that library from the app's
 * import map, and here it is handed the app's own clipboard, code colours, words, reports, notices
 * and forms. No screen of the app uses anything in this folder for itself, and no other file takes
 * anything from that library.
 *
 * It goes when `@prismshadow/penguin-ui` leaves the import map; that is the owner's decision.
 */
import type { ReactNode } from "react";
// ui-allow hand-before: only for plugins built with the old library, which goes when they do
import {
  ClipboardWriterProvider,
  CodeHighlighterProvider,
  UiStringsProvider,
} from "@prismshadow/penguin-ui";
import { writeClipboard } from "../lib/clipboard";
import { highlightCode } from "../lib/highlight/code-highlight";
import { OlderPluginReports } from "./reports";
import { uiStringsFor } from "./strings";
import { OlderPluginToasts } from "./toasts";

/** The clipboard and the code colours; around the whole app. */
export function OlderPluginProviders({ children }: { children: ReactNode }) {
  return (
    <ClipboardWriterProvider write={writeClipboard}>
      <CodeHighlighterProvider highlight={highlightCode}>{children}</CodeHighlighterProvider>
    </ClipboardWriterProvider>
  );
}

/** The library's own few words (a close cross's name, a "Copied") in the language on screen. */
export function OlderPluginWords({
  locale,
  children,
}: {
  locale: "zh" | "en";
  children: ReactNode;
}) {
  return <UiStringsProvider strings={uiStringsFor(locale)}>{children}</UiStringsProvider>;
}

/** Brings what such a plugin raises to the app's own notices and problem report; mounted once. */
export function OlderPluginBridges() {
  return (
    <>
      <OlderPluginReports />
      <OlderPluginToasts />
    </>
  );
}
