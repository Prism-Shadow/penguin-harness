/** What a server install is for a plugin and its reader, how it fails, and the icon it wears. */
import { useRef, type ReactNode } from "react";

import { CornerMark, StatusIcon, cn } from "@prismshadow/penguin-kit";
import type { Failure, InstallStage } from "@prismshadow/penguin-web/internal";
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
    <CornerMark ref={ref} corner="top-start" size="lg">
      <StatusIcon
        status={shown === "running" ? "running" : shown === "failed" ? "warning" : "success"}
      />
    </CornerMark>
  );
}
