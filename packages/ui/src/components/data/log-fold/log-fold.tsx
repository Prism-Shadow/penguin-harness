/**
 * A run's log behind a fold: a row naming itself with the app's collapse chevron, over a panel
 * that stays in the DOM and is `hidden` while closed (the WAI-ARIA disclosure pattern), with a
 * copy button for the whole of it while it is open. The machine dialog folds a job's log with it
 * (open from the start while the job runs), and the plugin install and uninstall dialogs fold
 * theirs (closed until asked). Closed or opened, it stays so while it is mounted: new lines never
 * open or close it.
 */
import { useId, useState } from "react";
import { ICON_GAP, ICON_SIZE } from "../../../icon-scale";
import { CopyButton } from "../../actions/copy-button/copy-button";
import { Chevron } from "../../icons/chevron/chevron";
import { LogView, type LogViewHeight } from "../log-view/log-view";

export interface LogFoldProps {
  lines: readonly string[];
  /** The run is still going: its latest line stands out. */
  running?: boolean;
  /** Open when it first mounts; afterwards only the reader opens or closes it. */
  defaultOpen?: boolean;
  /** The fold's own words ("Show log"). */
  toggleLabel: string;
  /** The copy button's name ("Copy log"). */
  copyLabel: string;
  /** The log region's accessible name. */
  logLabel: string;
  maxHeight?: LogViewHeight;
  className?: string;
}

export function LogFold({
  lines,
  running = false,
  defaultOpen = false,
  toggleLabel,
  copyLabel,
  logLabel,
  maxHeight = "sm",
  className = "",
}: LogFoldProps) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();
  return (
    <div className={className} data-log-fold={open ? "open" : "closed"}>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((was) => !was)}
          className={`flex items-center ${ICON_GAP.tight} rounded-sm text-xs font-semibold text-fg-muted transition-colors duration-150 hover:text-fg`}
        >
          <Chevron open={open} size={ICON_SIZE.chevronDense} />
          {toggleLabel}
        </button>
        {/* The whole log, as a code block copies its code: the button the code block wears. */}
        {open && <CopyButton size="sm" text={() => lines.join("\n")} label={copyLabel} />}
      </div>
      <div id={panelId} hidden={!open} className="pt-3">
        <LogView lines={lines} highlightLast={running} maxHeight={maxHeight} label={logLabel} />
      </div>
    </div>
  );
}
