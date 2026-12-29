/**
 * The terminal panel's body (「命令行终端」): the conversation's shells as the kit's closable tabs
 * (`Tabs` + `DockSubBar` / `DockTabList` / `DockTab` / `DockActions`: the panel's one bar under the
 * dock's header), a "+" for another shell
 * among the actions, and the shown shell's screen below.
 *
 * The strip lists exactly the conversation's live shells as the server reports them, on its
 * machine (dock-terminal.ts `ownTerminals`): a shell opened for it on another device shows up
 * here too, and no other conversation's ever does. The shown one is kept per conversation in the
 * dock store, falling back to the newest. An explicitly opened Session panel starts its first shell
 * if necessary; one that came back with its conversation or the window, and finds its shell ended,
 * says so and starts none by itself. With no shell — the last one closed or exited — the strip goes and the panel
 * shows one centred "New terminal" button, the way the browser panel does with no page, however
 * the panel was opened.
 *
 * The screen is the pooled xterm view (terminal-view-pool.tsx), adopted by DOM handoff and
 * claimed only while this body is on screen, so tab churn never reconnects a shell and a hidden
 * dock costs no live view.
 *
 * While the conversation's machine is out of reach the dock covers this body (dock-cover.tsx),
 * and the body holds still under it: the strip and the shown screen stay as they were — the list
 * leaves out a machine it cannot hear from, which is not the end of its shells — until the cover
 * goes and the list has heard from the machine again, so the screen is the same one, scrollback
 * and all, and reattaches on its own. Nothing is started on a machine the list has not heard
 * from: its absence from the list says nothing about the shells it holds.
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { PlusIcon, SquareTerminalIcon } from "lucide-react";
import {
  Button,
  ContextMenuTrigger,
  DockActions,
  DockSubBar,
  DockTab,
  DockTabList,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Spinner,
  Status,
  StatusIcon,
  Tabs,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Truncate,
} from "@prismshadow/penguin-kit";
import {
  RowContextMenu,
  S,
  TAB_MENU_MARK,
  copyAndSay,
  machineForTerminal,
  usePageArrival,
} from "@prismshadow/penguin-web/internal";
import {
  createShell,
  dockVersion,
  emptyTerminal,
  noteShells,
  ownTerminals,
  selectTerminal,
  shownTerminalId,
  subscribeDock,
  terminalMachineOf,
  useDockCovered,
  useDockOwner,
  useDockSessionId,
  useHeld,
  type DockPanelBodyProps,
} from "@prismshadow/penguin-library-session/web";
import type { SessionWorkbenchScope } from "@prismshadow/penguin-web-plugin";
import { useTerminalChrome } from "./terminal-appearance";
import { KillShellDialog } from "./terminal-kill-dialog";
import { terminalTabMenu } from "./terminal-menu";
import {
  displayTitle,
  killTerminal,
  liveTerminals,
  refreshTerminals,
  subscribeTerminals,
  terminalSourceAnswered,
} from "./terminal-list";
import type { TerminalInfo } from "./terminal-view";
import {
  dismissEndedTerminal,
  endedTerminals,
  focusTerminalView,
  showTerminalView,
  subscribeTerminalCloseRequests,
  subscribeTerminalViewStates,
  terminalViewState,
} from "./terminal-view-pool";

/** A shell's tab label: its stable number and live title, like a tmux status line. */
function shellLabel(info: TerminalInfo, ordinal: number): string {
  return `${info.seq ?? ordinal}: ${displayTitle(info.title) || info.name}`;
}

/**
 * The shown shell's screen: holds the pooled view while on screen. A hidden dock is not on screen
 * either: the view goes back to the pool, which keeps it for the way back (terminal-view-pool.tsx).
 * Taken and given back before the paint, so the first frame of a panel has its screen in it.
 */
function TerminalScreen({ id, active }: { id: string; active: boolean }) {
  // Machine-readable connection state on the body root, for tests and tooling — the screen
  // itself is the visible status.
  const viewState = useSyncExternalStore(subscribeTerminalViewStates, () =>
    terminalViewState(active ? id : null),
  );
  const bodyRef = useRef<HTMLDivElement | null>(null);
  // Whether the terminal was the last in its page to have the keyboard.
  const typing = useRef(false);
  useLayoutEffect(() => {
    const page = bodyRef.current?.closest("[data-dock-area]");
    const note = ({ target }: Event) => {
      typing.current = bodyRef.current?.contains(target as Node) === true;
    };
    page?.addEventListener("focusin", note);
    return () => page?.removeEventListener("focusin", note);
  }, []);
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body || !active) return;
    return showTerminalView(id, body);
  }, [id, active]);
  // A page brought back within its leave fade never hid: nothing is shown anew, and the composer
  // is about to take the keyboard, which nobody has.
  const arrival = usePageArrival();
  const arrived = useRef(arrival);
  useLayoutEffect(() => {
    if (arrived.current === arrival) return;
    arrived.current = arrival;
    if (active && typing.current) focusTerminalView(id);
  }, [arrival, id, active]);
  return (
    <div
      ref={bodyRef}
      data-testid="dock-terminal-body"
      data-terminal-id={id}
      data-status={viewState.status}
      className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background px-(--dock-gutter) py-2 text-foreground"
    />
  );
}

/** How long the shown shell's link is down before the panel says so: most gaps are shorter. */
const LINK_DOWN_MS = 1000;

/**
 * Says in the panel's bar that the shell `id` cannot be reached right now. Its screen looks as
 * ready as ever then, and what is typed shows up only once the link is back.
 */
function LinkDown({ id }: { id: string | null }) {
  const down = useSyncExternalStore(
    subscribeTerminalViewStates,
    () => terminalViewState(id).status === "reconnecting",
  );
  const [said, setSaid] = useState(false);
  useEffect(() => {
    if (!down) return;
    const timer = setTimeout(() => setSaid(true), LINK_DOWN_MS);
    return () => {
      clearTimeout(timer);
      setSaid(false);
    };
  }, [down]);
  return (
    <span role="status" className="flex min-w-0 max-w-1/2 shrink-0 items-center">
      {said && (
        <Status status="running" className="min-w-0" data-testid="terminal-link-down">
          <StatusIcon />
          <Truncate>{S.terminal.linkDown}</Truncate>
        </Status>
      )}
    </span>
  );
}

/**
 * Whether the list's word about `machine`'s shells can be taken: this server's always is, a
 * machine's once the list has heard from it.
 */
function heardFrom(machine: string | null): boolean {
  return machine === null || terminalSourceAnswered(machine);
}

export function TerminalPanel({
  active,
  scope,
}: DockPanelBodyProps & { scope?: SessionWorkbenchScope }) {
  const chrome = useTerminalChrome();
  const current = useDockSessionId();
  const sessionId = scope?.sessionId ?? current;
  // Without a scope of its own the panel is the docks' (`docked`): their page names the Session.
  const docks = useDockOwner();
  const docked = scope === undefined;
  const group = scope ?? docks?.session ?? undefined;
  // The conversation is being left: the panel asks for and starts nothing more (it is not
  // `active`), and what it draws stays as it was until the page is gone.
  const leaving = docks?.live === false;
  useSyncExternalStore(subscribeTerminals, liveTerminals);
  useSyncExternalStore(subscribeDock, dockVersion);
  const covered = useDockCovered();
  const machine = terminalMachineOf(group);
  const heard = useSyncExternalStore(subscribeTerminals, () => terminalSourceAnswered(machine));
  const owner = JSON.stringify([group?.projectId, group?.machineId, sessionId]);
  const ended = useSyncExternalStore(subscribeTerminalViewStates, endedTerminals).filter(
    (shell) => shell.sessionId === sessionId && machineForTerminal(shell.id) === machine,
  );
  const [checkedOwner, setCheckedOwner] = useState<string | null>(null);
  const latest = useRef({ group, ended });
  latest.current = { group, ended };
  // A scoped page is opened explicitly beside its Session. Polls, a hidden panel and the
  // resource directory never allocate. Closing the last tab does not re-run this effect; the
  // cover going does, for a panel first shown while its machine was out of reach.
  useEffect(() => {
    if (!active || !sessionId || covered) return;
    let left = false;
    const asked = latest.current.group;
    setCheckedOwner(null);
    void refreshTerminals().then(async () => {
      if (left) return;
      // One that ended meanwhile is there to be seen first; the next one is the reader's to start.
      const over = latest.current.ended.length > 0 || emptyTerminal(asked, docked) !== "start";
      const none = ownTerminals(asked).length === 0 && !over;
      if (none && heardFrom(terminalMachineOf(asked))) await createShell(asked, true, docked);
      if (!left) setCheckedOwner(owner);
    });
    return () => {
      left = true;
    };
  }, [active, sessionId, owner, covered, docked]);
  const empty = useHeld(emptyTerminal(group, docked), leaving);
  const checking = sessionId === null ? empty === "wait" : checkedOwner !== owner;
  const hold = leaving || covered || (machine !== null && !heard);
  // The list may still have a shell whose end the view has just heard of.
  const live = ownTerminals(group).filter((shell) => !ended.some(({ id }) => id === shell.id));
  const shells = useHeld([...live, ...ended], hold);
  const shown = useHeld(shownTerminalId(group, docked, ended), hold);
  const drawn = useHeld(active, leaving);
  // A list not read again since the panel came back may still have shells that ended long before.
  const usedIn = useRef<string | null>(null);
  const any = shown !== null;
  useEffect(() => {
    if (!active || sessionId === null || checking) usedIn.current = null;
    else if (any) {
      usedIn.current = sessionId;
      noteShells(sessionId, "open");
    } else if (usedIn.current === sessionId) noteShells(sessionId, "closed");
  }, [active, sessionId, checking, any]);

  // A shell's × ends the shell itself (server-side) — an easy mis-click beside its tab, so it
  // confirms first.
  const [confirmKill, setConfirmKill] = useState<{ id: string; label: string } | null>(null);
  const items = shells.map((info, index) => ({
    key: info.id,
    label: ended.includes(info)
      ? `${shellLabel(info, index + 1)} (${S.terminal.status.exited})`
      : shellLabel(info, index + 1),
    title: `${info.name} — ${info.cwd}`,
    cwd: info.cwd,
  }));
  const askKill = (id: string): void => {
    if (ended.some((shell) => shell.id === id)) return dismissEndedTerminal(id);
    const item = items.find((candidate) => candidate.key === id);
    if (item !== undefined) setConfirmKill({ id, label: item.label });
  };
  const killConfirmed = (): void => {
    if (confirmKill === null) return;
    setConfirmKill(null);
    void killTerminal(confirmKill.id);
  };

  // The terminal.close keys inside the shown shell take the ×'s path, confirmation included —
  // only for a shell this panel lists. The ref keeps one subscription per mount while the
  // handler reads the current strip.
  const closeRequest = useRef<(id: string) => void>(() => {});
  closeRequest.current = askKill;
  useEffect(
    () => (active ? subscribeTerminalCloseRequests((id) => closeRequest.current(id)) : undefined),
    [active],
  );

  const newShell = (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={S.terminal.newShell}
            data-testid="terminal-new-tab"
            onClick={() => void createShell(group, false, docked)}
          />
        }
      >
        <PlusIcon />
      </TooltipTrigger>
      <TooltipContent>{S.terminal.newShell}</TooltipContent>
    </Tooltip>
  );

  return (
    // ui-allow hand-frame: a terminal is read on its own light or dark, not on a picture
    <Tabs
      data-testid="terminal-panel"
      value={shown}
      onValueChange={(id: string) => selectTerminal(id, scope)}
      // ui-allow page-background: a terminal is read on its own light or dark, not on a picture
      className={`style-penguin h-full min-h-0 bg-background text-foreground ${chrome.root.className}`}
      style={chrome.root.style}
    >
      {items.length > 0 && (
        <DockSubBar size="sm">
          <DockTabList aria-label={S.terminal.tabsLabel}>
            {items.map((item) => (
              <RowContextMenu
                key={item.key}
                getItems={() =>
                  terminalTabMenu({
                    onNew: () => void createShell(scope),
                    onCopyPath: () => void copyAndSay(item.cwd),
                    onClose: () => askKill(item.key),
                  })
                }
              >
                <Tooltip>
                  {/* The tooltip says what the tab's name cannot: the shell and its folder. */}
                  <TooltipTrigger
                    render={
                      <ContextMenuTrigger
                        render={
                          <DockTab
                            value={item.key}
                            data-slot="dock-tab-trigger"
                            data-testid="terminal-tab"
                            data-tab-id={item.key}
                            data-active={item.key === shown}
                            onClose={() => askKill(item.key)}
                            // Named for its shell, as upstream's strip names it ("Close this
                            // terminal: 1: zsh"); the kit shows the same words as its title.
                            closeLabel={`${S.terminal.killShell}: ${item.label}`}
                            className={TAB_MENU_MARK}
                          />
                        }
                      />
                    }
                  >
                    <SquareTerminalIcon />
                    <span className="min-w-0 truncate">{item.label}</span>
                  </TooltipTrigger>
                  <TooltipContent>{item.title}</TooltipContent>
                </Tooltip>
              </RowContextMenu>
            ))}
          </DockTabList>
          <LinkDown key={shown} id={shown} />
          <DockActions>{newShell}</DockActions>
        </DockSubBar>
      )}
      {shown !== null ? (
        <TerminalScreen key={shown} id={shown} active={drawn} />
      ) : checking ? (
        <Empty className="flex-1">
          <EmptyHeader>
            <EmptyMedia>
              <Spinner />
            </EmptyMedia>
            <EmptyTitle>{S.terminal.status.connecting}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <Empty className="flex-1">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <SquareTerminalIcon />
            </EmptyMedia>
            <EmptyTitle>
              {empty === "ended" ? S.terminal.shellEnded : S.terminal.noShells}
            </EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button
              size="sm"
              data-testid="terminal-new-tab"
              disabled={sessionId === null}
              onClick={() => void createShell(group, false, docked)}
            >
              <PlusIcon />
              {S.terminal.newShell}
            </Button>
          </EmptyContent>
        </Empty>
      )}
      <KillShellDialog
        shell={confirmKill?.label ?? null}
        onCancel={() => setConfirmKill(null)}
        onConfirm={killConfirmed}
      />
    </Tabs>
  );
}
