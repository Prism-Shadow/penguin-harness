/**
 * A job's log behind a fold: a row naming itself with the app's collapse chevron, over a panel
 * that stays in the DOM and is `hidden` while closed (the WAI-ARIA disclosure pattern), with the
 * whole log to copy while it is open. Open from the start while the job runs, unless the caller
 * says otherwise (`startOpen`); closed or opened, it stays so for as long as it is mounted. A
 * machine's install and a plugin's install show their logs through it.
 *
 * Props only: the lines and every word are the caller's.
 */
import { useId, useState } from "react";
import { ICON_GAP, ICON_SIZE } from "../../../icon-scale";
import { CopyButton } from "../../actions/copy-button/copy-button";
import { Chevron } from "../../icons/chevron/chevron";
import { LogView } from "./log-view";

export interface LogFoldProps {
  lines: readonly string[];
  /** The job is still running: its latest line stands out, and the fold opens at first. */
  running: boolean;
  /** Whether the fold opens at first; `running` when omitted. */
  startOpen?: boolean;
  /** The fold's own words ("Show log"). */
  label: string;
  /** The copy button's name ("Copy log"). */
  copyLabel: string;
  /** The log region's accessible name: what the output is of. */
  logLabel: string;
  className?: string;
}

export function LogFold({
  lines,
  running,
  startOpen = running,
  label,
  copyLabel,
  logLabel,
  className = "",
}: LogFoldProps) {
  const [open, setOpen] = useState(() => startOpen);
  const panelId = useId();
  return (
    <div className={className} data-log-fold="">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((was) => !was)}
          className={`flex items-center ${ICON_GAP.tight} rounded-sm text-xs font-semibold text-fg-muted transition-colors duration-150 hover:text-fg`}
        >
          <Chevron open={open} size={ICON_SIZE.chevronDense} />
          {label}
        </button>
        {/* The whole log, as a code block copies its code: the button the code block wears. */}
        {open && <CopyButton size="sm" text={lines.join("\n")} label={copyLabel} />}
      </div>
      <div id={panelId} hidden={!open} className="pt-3">
        <LogView lines={lines} highlightLast={running} maxHeight="sm" label={logLabel} />
      </div>
    </div>
  );
}
