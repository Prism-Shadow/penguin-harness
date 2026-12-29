/**
 * What the app shows when the shell's tree cannot be drawn: a render error caught at its root
 * (app.tsx), or a module tree that failed to boot (main.tsx mounts `bootFailedRoot`). It leans
 * on nothing the broken tree provides — no router, no auth or Project context, no slot — only
 * the dictionary, the keymap and the kit's plain controls, so it draws whatever broke.
 *
 * Its ways out: a reload; a reload in safe mode, which skips every server contribution (the
 * usual suspect once a plugin has added a page); and the harness history, to roll the harness
 * back when the build itself is what broke. The command palette mounts beside the tree and
 * stays reachable over this panel too.
 *
 * And 「[报告问题]」 after the error: the report holds the error and its stack, redacted like every
 * report. The panel shows that report in a dialog of its own rather than through the app's
 * report host, which may be part of the tree that broke.
 */
import { useState } from "react";
import type { ComponentType } from "react";
import { Alert, AlertDescription, Button, Link } from "@prismshadow/penguin-kit";
import { CircleAlertIcon } from "lucide-react";
import { ErrorReportDialog, exceptionReport } from "../lib/report";
import type { ErrorReport } from "../lib/report";
import { useShortcutLabel } from "../lib/shortcuts/use-keymap";
import { S } from "../lib/strings";
import { HarnessHistoryOverlay } from "./harness-history-overlay";
import { isSafeMode, SAFE_PARAM, setSafeMode } from "./safe-mode";
import { SafeModeFrame } from "./safe-mode-notice";

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message || error.name;
  return String(error);
}

export function RescuePanel({
  error,
  what = "the page crashed while rendering",
}: {
  error: unknown;
  /** What happened, for the report. */
  what?: string;
}) {
  const t = S.rescue;
  // Whether the error happened in safe mode, fixed when the panel appears: entering safe mode
  // afterwards from the palette does not make the error the app's own.
  const [safe] = useState(isSafeMode);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [report, setReport] = useState<ErrorReport | null>(null);
  const palette = useShortcutLabel("palette.toggle");
  return (
    // ui-allow page-background: an error has to be readable whatever the page behind it became
    <div className="style-penguin flex h-full w-full items-center justify-center overflow-y-auto bg-background px-4 py-8 text-foreground">
      <section role="alert" aria-labelledby="rescue-title" className="w-full max-w-xl">
        <h1 id="rescue-title" className="text-lg font-semibold">
          {t.title}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">{t.desc}</p>
        <Alert variant="destructive" className="mt-4">
          <CircleAlertIcon />
          <AlertDescription className="font-mono text-xs break-words whitespace-pre-wrap">
            <span>
              {messageOf(error)}{" "}
              <Link
                tone="destructive"
                className="font-sans"
                render={
                  <button
                    type="button"
                    data-report-issue=""
                    onClick={() => setReport(exceptionReport(error, { what }))}
                  />
                }
              >
                {S.report.action}
              </Link>
            </span>
          </AlertDescription>
        </Alert>
        {safe ? <p className="mt-3 text-sm text-muted-foreground">{t.safeNote}</p> : null}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button size="sm" onClick={() => location.reload()}>
            {t.reload}
          </Button>
          {safe ? null : (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setSafeMode(true);
                // setSafeMode falls back to module memory when storage is blocked, and a
                // reload throws that away — the flag has to ride the address so startup
                // adopts it (safe-mode.ts) even where no storage write can stick.
                const url = new URL(window.location.href);
                url.searchParams.set(SAFE_PARAM, "");
                window.location.href = url.toString();
              }}
            >
              {t.reloadSafe}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => setHistoryOpen(true)}>
            {S.commandPalette.harnessHistory}
          </Button>
        </div>
        <p className="mt-4 text-xs text-muted-foreground">{t.paletteHint(palette)}</p>
      </section>
      <HarnessHistoryOverlay open={historyOpen} onClose={() => setHistoryOpen(false)} />
      <ErrorReportDialog report={report} onClose={() => setReport(null)} />
    </div>
  );
}

/** The root the app mounts when the module tree failed to boot: the panel, with the boot error. */
export function bootFailedRoot(error: unknown): ComponentType {
  return function BootFailed() {
    return (
      <SafeModeFrame>
        <RescuePanel error={error} what="the app's modules failed to load" />
      </SafeModeFrame>
    );
  };
}
