/**
 * The pieces every server install shows, whatever surface runs it: what the server step is for a
 * plugin and its reader (`ServerStep`), a failed install with where it stopped (`InstallFailure`),
 * the plugin's icon as the App Center draws an app being installed (`InstallIcon`), and the note a
 * row shows under it when the install failed (`InstallFailureNote`). The install guide
 * (plugin-install-guide.tsx) is built from them.
 */
import { useRef, type ReactNode } from "react";

import { Button, StatusIcon, cn } from "@prismshadow/penguin-kit";
import { TriangleAlertIcon } from "lucide-react";
import type { Failure } from "@prismshadow/penguin-ui";
import type { InstallStage } from "@prismshadow/penguin-web/internal";
import { S, failureWords } from "@prismshadow/penguin-web/internal";
import { usePresence, useSwapFade } from "@prismshadow/penguin-library-workspace/web/motion";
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

/**
 * The plugin's icon while it installs: dimmed while the install runs, with the kit's status icon
 * on its corner — running, a warning when it failed, success when it is ready. The mark overhangs
 * the icon, so the layout around it is the same in every state.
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
      <span
        className={cn(
          "flex transition-opacity duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast)",
          mark === "running" && "opacity-50",
        )}
      >
        {icon}
      </span>
      <InstallMark mark={mark} />
    </span>
  );
}

/** The corner mark fades in, one state gives way to the next with a fade, and it fades out. */
function InstallMark({ mark }: { mark: "running" | "failed" | "done" | null }) {
  const ref = useRef<HTMLSpanElement>(null);
  const last = useRef(mark ?? "running");
  if (mark !== null) last.current = mark;
  const shown = last.current;
  const mounted = usePresence(ref, mark !== null);
  useSwapFade(ref, shown);
  if (!mounted) return null;
  return (
    <span ref={ref} className="absolute -start-1.5 -top-1.5 flex rounded-full bg-background">
      <StatusIcon
        status={shown === "running" ? "running" : shown === "failed" ? "warning" : "success"}
        className="size-4"
      />
    </span>
  );
}

/**
 * Why a server install failed, as a note under the plugin's row card, with what to do next
 * instead of a dead end: another registry or mirror in Plugin Sources, or a zip import (an
 * admin's). Quiet words, the warning hue on their mark only, never red text; it stays until dismissed or the next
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
      <span className="inline-flex min-w-0 items-baseline gap-1 text-muted-foreground">
        <TriangleAlertIcon aria-hidden className="size-3.5 shrink-0 self-center text-warning" />
        <span className="min-w-0 break-words">
          {failureWords({ ...failure, text: words.failedNote(failure.text) })}
        </span>
      </span>
      {onOpenSources !== undefined && (
        <Button variant="link" size="sm" className="h-auto px-0" onClick={onOpenSources}>
          {words.sourcesSettings}
        </Button>
      )}
      {onConfigureWithAi !== undefined && (
        <Button variant="link" size="sm" className="h-auto px-0" onClick={onConfigureWithAi}>
          {words.configureWithAi}
        </Button>
      )}
      {onImportFile !== undefined && (
        <Button variant="link" size="sm" className="h-auto px-0" onClick={onImportFile}>
          {words.importFromFile}
        </Button>
      )}
      {onDismiss !== undefined && (
        <Button variant="link" size="sm" className="h-auto px-0" onClick={onDismiss}>
          {words.dismiss}
        </Button>
      )}
    </span>
  );
}
