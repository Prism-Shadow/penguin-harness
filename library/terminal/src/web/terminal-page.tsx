/**
 * Standalone terminal page (`/terminal`): a full-window terminal outside the app shell, reached
 * by address only (the dock keeps its terminals as tabs and never opens it). Its shells belong
 * to no conversation. It is deep-linkable:
 *
 *   /terminal                 reattach to this page's last terminal, else create one in `~`
 *   /terminal?id=<id>         attach exactly that terminal
 *   /terminal?cwd=/some/dir   create the terminal in that directory
 *   /terminal?name=<name>     display/session name for a newly created terminal
 *   /terminal?machine=<id>    the machine the pty is on (absent = this server)
 *
 * Once a terminal is attached, its id is written back into the URL (replaceState, no
 * navigation), so a reload — or copying the address to another window — reattaches to the
 * same shell. The server answers reattach with a Restore frame that repaints the entire
 * screen (scrollback, colours, cursor, input modes); the shell itself never notices.
 *
 * When `?id=` points at a terminal that no longer exists (server restart, reaped after
 * exit), a fresh shell is created with the URL's cwd/name — the page always ends in a
 * usable terminal rather than a dead end.
 *
 * The page owns its own height rather than filling `#root`: on a touch device it is sized
 * to the visual viewport, so a soft keyboard takes its bite out of the terminal instead of
 * covering the bottom rows. The header compacts to fit a phone — the label and the status
 * word go, the working directory truncates, and the marks that carry the meaning (the
 * status dot, the "+") stay, each naming itself.
 */
import { useCallback, useMemo, useState } from "react";
import { PlusIcon } from "@prismshadow/penguin-ui/icons";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  ICON_SIZE,
} from "@prismshadow/penguin-ui/primitives";
import {
  S,
  useCoarsePointer,
  useVisualViewportHeight,
  rememberTerminalMachine,
} from "@prismshadow/penguin-web/internal";
import { useTerminalChrome } from "./terminal-appearance";
import { killTerminal } from "./terminal-list";
import {
  TerminalView,
  fetchJson,
  probeJson,
  type TerminalInfo,
  type TerminalStatus,
} from "./terminal-view";

const STORAGE_KEY = "penguin.terminal.page.id";

export interface TerminalPageParams {
  id: string | null;
  cwd: string;
  name: string | null;
  /**
   * The machine the terminal is (or should be) on. In the URL because this page is opened
   * in a NEW window: nothing in it has seen a terminal list yet, so the in-memory map that
   * addresses every other terminal call is empty here and the URL is the only thing that
   * can say where the pty lives.
   */
  machine: string | null;
}

/** Parses the /terminal search string into attach parameters (exported for tests). */
export function parseTerminalParams(search: string): TerminalPageParams {
  const params = new URLSearchParams(search);
  const id = params.get("id");
  const cwd = params.get("cwd");
  const name = params.get("name");
  const machine = params.get("machine");
  return {
    id: id && id.trim() ? id.trim() : null,
    cwd: cwd && cwd.trim() ? cwd.trim() : "~",
    name: name && name.trim() ? name.trim() : null,
    machine: machine && machine.trim() ? machine.trim() : null,
  };
}

/**
 * Rewrites `?id=` in place (keeping cwd/name so "New terminal" can recreate alike). The entry's
 * state is kept: the router stores its position in it, and back and forward measure from it.
 */
function writeIdToUrl(id: string): void {
  const url = new URL(location.href);
  url.searchParams.set("id", id);
  history.replaceState(history.state, "", url);
}

async function attachOrCreate(
  params: TerminalPageParams,
  cols: number,
  rows: number,
): Promise<TerminalInfo> {
  // 1. An explicit id wins (a deep link). A dead-but-not-yet-reaped
  //    terminal is still returned so the user sees its final screen and exit status.
  if (params.id) {
    // Seeded before the probe, so this and every later call about it — attach, resize,
    // kill — address the machine that holds it.
    rememberTerminalMachine(params.id, params.machine);
    const existing = await probeJson<TerminalInfo>(`/api/terminals/${params.id}`).catch(() => null);
    if (existing) return existing;
  } else {
    // 2. Bare visit: reattach to this page's previous terminal when it is still alive.
    const storedId = localStorage.getItem(STORAGE_KEY);
    if (storedId) {
      rememberTerminalMachine(storedId, params.machine);
      const stored = await probeJson<TerminalInfo>(`/api/terminals/${storedId}`).catch(() => null);
      if (stored?.alive) return stored;
    }
  }

  // 3. Create afresh from the URL's cwd/name — on the machine the cwd is a path ON.
  const created = await fetchJson<TerminalInfo>(
    "/api/terminals",
    {
      method: "POST",
      body: JSON.stringify({
        cwd: params.cwd,
        cols,
        rows,
        ...(params.name !== null ? { name: params.name } : {}),
      }),
    },
    params.machine,
  );
  rememberTerminalMachine(created.id, params.machine);
  return created;
}

export function TerminalPage() {
  const chrome = useTerminalChrome();
  const coarsePointer = useCoarsePointer();
  const viewportHeight = useVisualViewportHeight(coarsePointer);
  const [status, setStatus] = useState<TerminalStatus>("connecting");
  const [detail, setDetail] = useState<string>("");
  const [info, setInfo] = useState<TerminalInfo | null>(null);
  const [generation, setGeneration] = useState(0);

  // window.location, not useLocation(): the id is written back with history.replaceState,
  // which the router never observes — its location object would go stale after the first
  // attach. Re-read on each restart (generation bump).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const params = useMemo(() => parseTerminalParams(window.location.search), [generation]);

  const ensure = useCallback(
    async (cols: number, rows: number): Promise<TerminalInfo> => {
      const terminal = await attachOrCreate(
        parseTerminalParams(window.location.search),
        cols,
        rows,
      );
      localStorage.setItem(STORAGE_KEY, terminal.id);
      writeIdToUrl(terminal.id);
      return terminal;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [generation],
  );

  /** "New terminal": drop the current session and recreate from cwd/name (id removed). */
  const restart = useCallback(() => {
    localStorage.removeItem(STORAGE_KEY);
    const url = new URL(location.href);
    url.searchParams.delete("id");
    history.replaceState(history.state, "", url);
    setStatus("connecting");
    setDetail("");
    setInfo(null);
    setGeneration((n) => n + 1);
  }, []);

  const onStatus = useCallback((next: TerminalStatus, statusDetail: string) => {
    setStatus(next);
    setDetail(statusDetail);
  }, []);

  /**
   * The terminal.close shortcut (⌃⌥` / Ctrl+Alt+` by default) inside the terminal takes the dock
   * tab's × path — confirm, then end the shell —
   * and then closes this window, which exists only to host that shell. A window the browser
   * will not let a script close (one opened by address rather than by the dock's detach)
   * stays, showing the exited shell with "New terminal" one click away. The kill is awaited
   * first so the dock's detach watcher, which probes the shell when the window closes, finds
   * it ended rather than restoring a tab for it.
   */
  const [confirmKill, setConfirmKill] = useState(false);
  const killConfirmed = useCallback(async () => {
    if (!info) return;
    setConfirmKill(false);
    await killTerminal(info.id);
    window.close();
  }, [info]);

  const statusText =
    status === "exited" && detail
      ? `${S.terminal.status.exited} — ${S.terminal.exitedWithCode(detail)}`
      : `${S.terminal.status[status]}${status === "error" && detail ? ` — ${detail}` : ""}`;

  return (
    <div
      // dvh for the browser's collapsing toolbars, an explicit pixel height (touch only)
      // for the soft keyboard — see useVisualViewportHeight.
      style={viewportHeight !== null ? { height: viewportHeight } : undefined}
      className={`flex h-[100dvh] w-full flex-col ${chrome.surface}`}
    >
      <header
        className={`flex shrink-0 items-center gap-2 border-b px-3 py-2 text-xs sm:gap-3 sm:px-4 ${chrome.border}`}
      >
        <span className="hidden shrink-0 font-medium sm:inline">{S.terminal.title}</span>
        <span className={`min-w-0 flex-1 truncate ${chrome.muted}`}>{info?.cwd ?? params.cwd}</span>
        <span
          data-testid="terminal-status"
          data-status={status}
          // The dot is the whole mark on a phone, so the sentence it stands for has to
          // reach a screen reader from somewhere: the sr-only copy carries it, and the
          // tooltip shows it on hover either way.
          data-tooltip={statusText}
          // A failure's sentence carries the server's whole error, so it truncates rather
          // than push the new-shell button out of the bar, and it is capped at half the bar so
          // the working directory beside it keeps the other half.
          className={`flex min-w-0 max-w-[50%] items-center gap-1 ${
            status === "ready"
              ? chrome.success
              : status === "connecting" || status === "reconnecting"
                ? chrome.attention
                : chrome.danger
          }`}
        >
          <span aria-hidden className="shrink-0">
            ●
          </span>
          <span className="hidden min-w-0 truncate sm:block">{statusText}</span>
          <span className="sr-only sm:hidden">{statusText}</span>
        </span>
        <button
          type="button"
          data-testid="terminal-new-shell"
          onClick={restart}
          aria-label={S.terminal.newShell}
          data-tooltip={S.terminal.newShell}
          className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded border px-2 py-1 ${chrome.outlineButton}`}
        >
          <PlusIcon size={ICON_SIZE.rowLead} />
          <span className="hidden sm:inline">{S.terminal.newShell}</span>
        </button>
      </header>
      <TerminalView
        key={generation}
        ensure={ensure}
        onStatus={onStatus}
        onInfo={setInfo}
        onCloseRequest={info ? () => setConfirmKill(true) : undefined}
        className="min-h-0 flex-1 overflow-hidden px-2 py-1"
      />
      <AlertDialog open={confirmKill} onClose={() => setConfirmKill(false)}>
        <AlertDialogContent title={S.dock.killConfirmTitle}>
          <AlertDialogBody>
            {info && (
              <p className="break-words text-sm text-gray-600 dark:text-gray-300">
                {S.dock.killConfirmBody(info.name)}
              </p>
            )}
          </AlertDialogBody>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setConfirmKill(false)}>
              {S.common.cancel}
            </AlertDialogCancel>
            <AlertDialogAction onClick={() => void killConfirmed()}>
              {S.terminal.killShell}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
