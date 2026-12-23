/**
 * Harness history, as an overlay over whatever the user was doing — not a page, so
 * closing it returns to exactly where they were. It fills the viewport short of a small
 * margin (a kit Dialog); Escape, the close button, or a click on the margin closes it.
 *
 * It lists the versions this server's data root committed through hot updates,
 * newest first, and what each push changed — provenance, the content-addressed bundles,
 * and the interface table (ifaces.json) it was built from, diffed against the version
 * before it: nodes of the tree that appeared, vanished or rewired; interfaces whose
 * members changed. A push is shown as what it changed, not as a hash.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Alert,
  AlertAction,
  AlertDescription,
  Badge,
  Button,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Empty,
  EscapeStep,
  EmptyDescription,
  EmptyHeader,
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
  Segmented,
  SegmentedItem,
  Skeleton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { CircleAlertIcon } from "lucide-react";
import type {
  HarnessHistoryEntry,
  IfaceChange,
  MemberChange,
  ModuleChange,
  VersionHistoryDiffResponse,
  VersionHistoryResponse,
} from "@prismshadow/penguin-server/api";
import * as api from "../api/endpoints";
import { openUserEvents } from "../api/sse";
import { formatDateTime } from "../lib/format";
import { S } from "../lib/strings";
import { failureNode, toldNode } from "../lib/failure";
import { ModuleTreeView } from "./module-tree-view";

/** The last path segment without its extension: `store/platform/1a2b….mjs` → `1a2b…`. */
function shortSha(pointer: string | null): string {
  if (pointer === null) return "—";
  const base = pointer.slice(pointer.lastIndexOf("/") + 1);
  return base.replace(/\.[a-z]+$/i, "");
}

const changeTone: Record<MemberChange["change"], "success" | "destructive" | "warning"> = {
  added: "success",
  removed: "destructive",
  changed: "warning",
};

function isCurrent(
  entry: HarnessHistoryEntry,
  current: VersionHistoryResponse["current"],
): boolean {
  return (
    current !== null &&
    current.bundles.platform === entry.bundles.platform &&
    current.bundles.web === entry.bundles.web
  );
}

function Members({ label, items }: { label: string; items: MemberChange[] }) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-wrap items-baseline gap-1.5 text-xs">
      <span className="text-muted-foreground">{label}</span>
      {items.map((m) => (
        <span key={m.name} className="inline-flex items-center gap-1 font-mono">
          <Badge variant={changeTone[m.change]}>{S.harnessHistory.change[m.change]}</Badge>
          {m.name}
        </span>
      ))}
    </div>
  );
}

function ModuleRow({ m }: { m: ModuleChange }) {
  const t = S.harnessHistory;
  return (
    <Item variant="outline" size="sm" className="flex-col items-stretch">
      <ItemTitle className="font-mono">
        <Badge variant={changeTone[m.change]}>{t.change[m.change]}</Badge>
        {m.name}
        {m.kind ? (
          <span className="text-xs text-muted-foreground">
            {m.kind.from ?? "—"} → {m.kind.to ?? "—"}
          </span>
        ) : null}
      </ItemTitle>
      {m.change === "changed" ? (
        <ItemContent className="gap-1">
          <Members label={t.requires} items={m.requires} />
          <Members label={t.provides} items={m.provides} />
          <Members label={t.contributes} items={m.contributes} />
          <Members label={t.children} items={m.children} />
          <Members label={t.exports} items={m.exports} />
        </ItemContent>
      ) : null}
    </Item>
  );
}

function IfaceRow({ i }: { i: IfaceChange }) {
  const t = S.harnessHistory;
  return (
    <Item variant="outline" size="sm" className="flex-col items-stretch">
      <ItemTitle className="min-w-0 font-mono">
        <Badge variant={changeTone[i.change]}>{t.change[i.change]}</Badge>
        {i.key.slice(i.key.indexOf("#") + 1)}
        {/* The file part may be cut: the whole key is the hint. */}
        <Tooltip>
          <TooltipTrigger
            render={<span className="min-w-0 truncate text-xs text-muted-foreground" />}
          >
            {i.key.slice(0, i.key.indexOf("#"))}
          </TooltipTrigger>
          <TooltipContent>{i.key}</TooltipContent>
        </Tooltip>
      </ItemTitle>
      {i.change === "changed" ? (
        <ItemContent className="gap-1">
          <Members label={t.methods} items={i.methods} />
          <Members label={t.fields} items={i.fields} />
          <Members label={t.slots} items={i.slots} />
        </ItemContent>
      ) : null}
    </Item>
  );
}

/** The history could not be read. */
function historyFailure(err: unknown): ReactNode {
  return failureNode(err, { what: "the harness history could not be read" });
}

type DiffLoad =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "error"; failure: ReactNode }
  | { state: "ready"; diff: VersionHistoryDiffResponse };

export function HarnessHistoryOverlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = S.harnessHistory;
  const [history, setHistory] = useState<VersionHistoryResponse | null>(null);
  const [error, setError] = useState<ReactNode>(null);
  // Raised by "Retry", which reads the list (below: the version's changes) once more.
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState(0);
  const [diff, setDiff] = useState<DiffLoad>({ state: "idle" });
  const [diffAttempt, setDiffAttempt] = useState(0);
  // What the detail pane shows for the selected version: its changes, or its whole tree.
  const [view, setView] = useState<"changes" | "tree">("changes");
  // Rollback: armed by the first click, sent by the second. A push that lands replaces the
  // platform and the runtime tells every tab to reload (`web_updated`, state/sessions.tsx),
  // so success never reports here; the history is polled only for a refusal, which the
  // platform that asked keeps as `lastRollback` because it is the one still running.
  const [rollback, setRollback] = useState<
    | { state: "idle" }
    | { state: "armed"; id: string }
    | { state: "pushing"; id: string }
    | { state: "error"; failure: ReactNode }
  >({ state: "idle" });

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setHistory(null);
    setError(null);
    setSelected(0);
    void api
      .getVersionHistory()
      .then((data) => {
        if (!cancelled) setHistory(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(historyFailure(err));
      });
    return () => {
      cancelled = true;
    };
  }, [open, attempt]);

  const reload = () =>
    api
      .getVersionHistory()
      .then((data) => setHistory(data))
      .catch((err: unknown) => setError(historyFailure(err)));

  const startRollback = async (id: string) => {
    setRollback({ state: "pushing", id });
    // The swap's own signal (`web_updated` on /api/events) is wired to a reload inside
    // SessionsProvider — which is inside RequireAuth and gone from every tree this overlay is
    // a recovery surface for (route crash, boot failure, the /app page's partial wiring).
    // Listen directly, so a successful rollback reloads this tab instead of running out the
    // poll below into a false "timeout".
    const conn = openUserEvents({
      onRecord: () => undefined,
      onServerEvent: (ev) => {
        if (ev.type === "web_updated") {
          conn.close();
          window.location.reload();
        }
      },
    });
    try {
      await api.rollbackVersion(id);
      // The swap, if it comes, reloads this tab; what can arrive here is the refusal.
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        try {
          const h = await api.getVersionHistory();
          if (h.lastRollback?.id === id) {
            setRollback({
              state: "error",
              failure: toldNode(h.lastRollback.error, {
                what: "a harness rollback failed",
                detail: h.lastRollback.error,
              }),
            });
            setHistory(h);
            return;
          }
        } catch {
          // mid-swap: the seam queues or refuses; keep polling
        }
      }
      setRollback({
        state: "error",
        failure: toldNode(S.harnessHistory.rollbackTimeout, {
          what: "a harness rollback did not finish in time",
          detail: null,
        }),
      });
      await reload();
    } catch (err) {
      setRollback({
        state: "error",
        failure: failureNode(err, { what: "a harness rollback failed" }),
      });
    } finally {
      conn.close();
    }
  };

  const entries = useMemo(() => history?.entries ?? [], [history]);
  const entry = entries[selected] ?? null;
  const previous = entries[selected + 1] ?? null;

  // The diff is "this version against the one before it": the previous entry's table when
  // it has one, else nothing — so the oldest recorded table reads as everything appearing.
  useEffect(() => {
    if (entry === null || entry.ifaces === null) {
      setDiff({ state: "idle" });
      return;
    }
    let cancelled = false;
    setDiff({ state: "loading" });
    void api
      .getVersionHistoryDiff(previous?.ifaces?.hash ?? "none", entry.ifaces.hash)
      .then((d) => {
        if (!cancelled) setDiff({ state: "ready", diff: d });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setDiff({
          state: "error",
          failure: failureNode(err, {
            what: "a harness version's changes could not be read",
          }),
        });
      });
    return () => {
      cancelled = true;
    };
  }, [entry, previous, diffAttempt]);

  const muted = "text-sm text-muted-foreground";
  const failed = (failure: ReactNode, className = "", retry?: () => void) => (
    <Alert variant="destructive" className={className}>
      <CircleAlertIcon />
      <AlertDescription>{failure}</AlertDescription>
      {retry && (
        <AlertAction>
          <Button size="sm" variant="outline" onClick={retry}>
            {S.common.retry}
          </Button>
        </AlertAction>
      )}
    </Alert>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      {/* 12px off every edge (the top one below the title-bar band): enough to read as a layer
          over the app, not a page of it. */}
      <DialogContent className="top-[calc(var(--window-band-height,0px)+0.75rem)] bottom-3 left-3 right-3 flex h-auto max-h-none w-auto max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
        <DialogHeader className="border-b border-border px-5 py-3 pe-12">
          <DialogTitle>{t.title}</DialogTitle>
          <DialogDescription>{t.pageDesc}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="mx-auto max-w-6xl">
            {error !== null && failed(error, "mt-4", () => setAttempt((n) => n + 1))}

            {history === null ? (
              error === null && (
                <div className="mt-6 space-y-2">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-9 w-full" />
                </div>
              )
            ) : entries.length === 0 ? (
              <Empty className="mt-6">
                <EmptyHeader>
                  <EmptyDescription>{t.empty}</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <div className="mt-6 grid gap-6 md:grid-cols-[minmax(260px,320px)_1fr]">
                <ItemGroup aria-label={t.title} className="gap-1">
                  {entries.map((e, i) => (
                    <Item
                      key={`${e.bundles.platform ?? ""}-${i}`}
                      size="sm"
                      variant={i === selected ? "muted" : "default"}
                      render={<button type="button" />}
                      onClick={() => setSelected(i)}
                      aria-current={i === selected ? "true" : undefined}
                      className="text-start"
                    >
                      <ItemContent>
                        <ItemTitle className="w-full justify-between font-mono">
                          <span className="truncate">{e.source?.revision ?? t.noProvenance}</span>
                          {isCurrent(e, history.current) ? (
                            <Badge variant="success">{t.current}</Badge>
                          ) : null}
                        </ItemTitle>
                        <ItemDescription className="flex justify-between gap-2">
                          <span>{e.pushedAt ? formatDateTime(e.pushedAt) : "—"}</span>
                          <span className="font-mono">
                            {e.ifaces ? e.ifaces.hash.slice(0, 8) : t.noTableShort}
                          </span>
                        </ItemDescription>
                      </ItemContent>
                    </Item>
                  ))}
                </ItemGroup>

                {entry === null ? null : (
                  <section className="min-w-0">
                    <h2 className="font-mono text-lg">
                      {entry.source?.revision ?? t.noProvenance}
                    </h2>
                    {entry.source ? (
                      <p className={`break-all ${muted}`}>{entry.source.repo}</p>
                    ) : null}
                    <DescriptionList className="mt-3">
                      <DescriptionListItem>
                        <DescriptionListTerm>{t.pushedAt}</DescriptionListTerm>
                        <DescriptionListDetails>
                          {entry.pushedAt ? formatDateTime(entry.pushedAt) : "—"}
                        </DescriptionListDetails>
                      </DescriptionListItem>
                      <DescriptionListItem>
                        <DescriptionListTerm>{t.bundles}</DescriptionListTerm>
                        <DescriptionListDetails className="break-all font-mono text-xs">
                          platform {shortSha(entry.bundles.platform)} · cli{" "}
                          {shortSha(entry.bundles.cli)} · web {shortSha(entry.bundles.web)}
                        </DescriptionListDetails>
                      </DescriptionListItem>
                      <DescriptionListItem>
                        <DescriptionListTerm>{t.table}</DescriptionListTerm>
                        <DescriptionListDetails className="break-all font-mono text-xs">
                          {entry.ifaces
                            ? `${entry.ifaces.hash} · ${t.tableCounts(entry.ifaces.nodes, entry.ifaces.interfaces, entry.ifaces.types)}`
                            : t.noTable}
                        </DescriptionListDetails>
                      </DescriptionListItem>
                    </DescriptionList>

                    {!isCurrent(entry, history.current) ? (
                      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                        {!entry.rollbackable ? (
                          <span className="text-muted-foreground">{t.notKept}</span>
                        ) : rollback.state === "armed" && rollback.id === entry.id ? (
                          <>
                            <EscapeStep
                              onEscape={() => setRollback({ state: "idle" })}
                              back={() => document.getElementById(`rollback-${entry.id}`)}
                            />
                            <span>{t.rollbackConfirm}</span>
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={() => void startRollback(entry.id)}
                            >
                              {t.rollbackYes}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setRollback({ state: "idle" })}
                            >
                              {S.common.cancel}
                            </Button>
                          </>
                        ) : rollback.state === "pushing" && rollback.id === entry.id ? (
                          <span role="status">{t.rollbackPushing}</span>
                        ) : (
                          <Button
                            id={`rollback-${entry.id}`}
                            size="sm"
                            variant="outline"
                            onClick={() => setRollback({ state: "armed", id: entry.id })}
                          >
                            {t.rollback}
                          </Button>
                        )}
                        {rollback.state === "error" ? (
                          <span className="text-destructive">{rollback.failure}</span>
                        ) : null}
                      </div>
                    ) : null}

                    <Segmented
                      className="mt-6"
                      aria-label={t.title}
                      value={view}
                      onValueChange={(v) => setView(v as "changes" | "tree")}
                    >
                      <SegmentedItem value="changes">{t.viewChanges}</SegmentedItem>
                      <SegmentedItem value="tree">{t.viewTree}</SegmentedItem>
                    </Segmented>
                    {view === "tree" ? (
                      entry.ifaces === null ? (
                        <p className={`mt-2 ${muted}`}>{t.noTable}</p>
                      ) : (
                        <ModuleTreeView hash={entry.ifaces.hash} />
                      )
                    ) : (
                      <>
                        <h3 className="mt-6 text-sm font-semibold text-muted-foreground">
                          {previous
                            ? t.changesSince(
                                previous.source?.revision ??
                                  previous.ifaces?.hash.slice(0, 8) ??
                                  "—",
                              )
                            : t.changesFirst}
                        </h3>
                        {entry.ifaces === null ? (
                          <p className={`mt-2 ${muted}`}>{t.noTable}</p>
                        ) : diff.state === "loading" || diff.state === "idle" ? (
                          <Skeleton className="mt-2 h-9 w-full" />
                        ) : diff.state === "error" ? (
                          failed(diff.failure, "mt-2", () => setDiffAttempt((n) => n + 1))
                        ) : diff.diff.modules.length + diff.diff.ifaces.length === 0 &&
                          diff.diff.types.added +
                            diff.diff.types.removed +
                            diff.diff.types.changed ===
                            0 ? (
                          <p className={`mt-2 ${muted}`}>{t.noChanges}</p>
                        ) : (
                          <div className="mt-2 flex flex-col gap-4">
                            {diff.diff.modules.length > 0 ? (
                              <div>
                                <h4 className="mb-1 text-sm font-medium">
                                  {t.nodes(diff.diff.modules.length)}
                                </h4>
                                <ItemGroup className="gap-1">
                                  {diff.diff.modules.map((m) => (
                                    <ModuleRow key={m.name} m={m} />
                                  ))}
                                </ItemGroup>
                              </div>
                            ) : null}
                            {diff.diff.ifaces.length > 0 ? (
                              <div>
                                <h4 className="mb-1 text-sm font-medium">
                                  {t.interfaces(diff.diff.ifaces.length)}
                                </h4>
                                <ItemGroup className="gap-1">
                                  {diff.diff.ifaces.map((i) => (
                                    <IfaceRow key={i.key} i={i} />
                                  ))}
                                </ItemGroup>
                              </div>
                            ) : null}
                            <p className="text-xs text-muted-foreground">
                              {t.typesSummary(
                                diff.diff.types.added,
                                diff.diff.types.removed,
                                diff.diff.types.changed,
                              )}
                            </p>
                          </div>
                        )}
                      </>
                    )}
                  </section>
                )}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
