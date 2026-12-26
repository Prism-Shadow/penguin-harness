/**
 * The pieces every server install shows, whatever surface runs it: what the server step is for a
 * plugin and its reader (`ServerStep`), a failed install with where it stopped (`InstallFailure`),
 * the plugin's icon as the App Center draws an app being installed (`InstallIcon`), and the note a
 * row shows under it when the install failed (`InstallFailureNote`). The install guide
 * (plugin-install-guide.tsx) is built from them.
 */
import type { ReactNode } from "react";

import {
  Button,
  FailureText,
  GlyphIcon,
  ICON_SIZE,
  ICONS,
  InstallRing,
} from "@prismshadow/penguin-ui";
import type { Failure } from "@prismshadow/penguin-ui";
import type { InstallStage } from "@prismshadow/penguin-web/internal";
import { S, toneInk } from "@prismshadow/penguin-web/internal";
import type { DownloadProgress } from "./install-progress";

/** What the server step is for this plugin and this reader. */
export type ServerStep =
  /** On the server already (or, for a module, running for this Project). */
  | "done"
  /** Not on the server: an admin installs it. */
  | "install"
  /** A server module the build ships, not run by this Project yet: an admin enables it. */
  | "enable"
  /** Not on the server, with Agent content or unread contents: a member asks an admin. */
  | "ask"
  /** Not on the server, server modules alone: a member cannot act. */
  | "held"
  /** Listed, but the selected machine has not reported a running module. */
  | "unavailable";

/** A server install that failed: why, and where the server's reports stood when it did. */
export interface InstallFailure {
  /** The words and, for a failure rather than a refusal, the report they offer. */
  failure: Failure;
  stage: InstallStage | null;
  progress: DownloadProgress | null;
}

/** The ring stands this far outside the icon, as the App Center's does around a tile. */
const RING_GAP_PX = 6;

/**
 * The plugin's icon as the App Center draws an app being installed: dimmed under a turning ring
 * while the install runs, the attention mark on its corner when it failed, a check when it is
 * ready. The marks overhang the icon, so the row's layout is the same in every state.
 */
export function InstallIcon({
  icon,
  size,
  mark,
}: {
  icon: ReactNode;
  size: number;
  mark: "running" | "failed" | "done" | null;
}) {
  return (
    <span className="relative flex shrink-0" style={{ width: size, height: size }}>
      <span className={`flex ${mark === "running" ? "opacity-50" : ""}`}>{icon}</span>
      {mark === "running" && (
        <InstallRing
          size={size + 2 * RING_GAP_PX}
          className="pointer-events-none absolute -left-1.5 -top-1.5 text-accent"
        />
      )}
      {(mark === "failed" || mark === "done") && (
        <span
          aria-hidden
          className={`absolute -left-1.5 -top-1.5 rounded-full bg-canvas ${
            mark === "failed" ? toneInk.attention : toneInk.success
          }`}
        >
          <GlyphIcon
            d={mark === "failed" ? ICONS.triangleAlert : ICONS.checkCircle}
            size={ICON_SIZE.rowLead}
          />
        </span>
      )}
    </span>
  );
}

/**
 * Why a server install failed, as a note under the plugin's row card, with what to do next
 * instead of a dead end: another registry or mirror in Plugin Sources, or a zip import (an
 * admin's). Attention ink with its mark, never red text; it stays until dismissed or the next
 * attempt.
 */
export function InstallFailureNote({
  failure,
  onOpenSources,
  onConfigureWithAi,
  onImportFile,
  onDismiss,
}: {
  failure: Failure;
  onOpenSources?: (() => void) | undefined;
  onConfigureWithAi?: (() => void) | undefined;
  onImportFile?: (() => void) | undefined;
  onDismiss?: (() => void) | undefined;
}) {
  const words = S.plugins.installModel;
  return (
    <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1" data-testid="install-failure">
      <span className={`inline-flex min-w-0 items-baseline gap-1 ${toneInk.attention}`}>
        <GlyphIcon
          d={ICONS.triangleAlert}
          size={ICON_SIZE.inlineGlyph}
          className="shrink-0 self-center"
        />
        <span className="min-w-0 break-words">
          <FailureText failure={{ ...failure, text: words.failedNote(failure.text) }} />
        </span>
      </span>
      {onOpenSources !== undefined && (
        <Button variant="link" size="sm" onClick={onOpenSources}>
          {words.sourcesSettings}
        </Button>
      )}
      {onConfigureWithAi !== undefined && (
        <Button variant="link" size="sm" onClick={onConfigureWithAi}>
          {words.configureWithAi}
        </Button>
      )}
      {onImportFile !== undefined && (
        <Button variant="link" size="sm" onClick={onImportFile}>
          {words.importFromFile}
        </Button>
      )}
      {onDismiss !== undefined && (
        <Button variant="link" size="sm" onClick={onDismiss}>
          {words.dismiss}
        </Button>
      )}
    </span>
  );
}
