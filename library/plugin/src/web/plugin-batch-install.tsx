/**
 * The batch download as the kit's floating panel in the corner: the page stays usable under it
 * (`aria-modal="false"`, no scrim), and Escape cancels before the download, folds the panel while
 * it runs and closes it after. The body lists every package before consent, grouped by machine,
 * each row with why it is needed, its own status and, while its server can still stop it, its cancel.
 *
 * `inlinePortal` portals the panel inside the caller's own focus scope (e.g. Settings), takes the
 * focus on opening and gives it back on closing.
 */
import { useRef, useState, type ReactElement, type ReactNode } from "react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Checkbox,
  FloatingPanel,
  FloatingPanelBody,
  FloatingPanelContent,
  FloatingPanelDescription,
  FloatingPanelFooter,
  FloatingPanelHeader,
  FloatingPanelTitle,
  Fold,
  FoldContent,
  FoldTrigger,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
  Label,
  Link,
  PageOverlaysProvider,
  Progress,
  Status,
  StatusIcon,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  type RunStatus,
} from "@prismshadow/penguin-kit";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  DownloadIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import {
  formatBytes,
  S,
  installStepWords,
  type DownloadProgress,
  type FailedPluginDownload,
} from "@prismshadow/penguin-web/internal";
import {
  DEFAULT_MACHINE_ID,
  batchItemKey,
  failedDownloads,
  groupByMachine,
  itemState,
  settledWell,
  type BatchItemState,
  type BatchItemStatus,
  type BatchPluginItem,
  type BatchStates,
  type MachineGroup,
  type PluginInstallReason,
} from "./batch-items";
import { useBatchQueue, type BatchPhase, type BatchQueueOptions } from "./use-batch-queue";

export interface PluginBatchInstallModalProps extends BatchQueueOptions {
  /** When true, renders inline inside the parent DOM (e.g. a modal focus trap) instead of portaling to body. */
  inlinePortal?: boolean | undefined;
  title?: string | undefined;
  machineLabel?: string | undefined;
  impactNote?: string | undefined;
  dontAskLabel?: string | undefined;
  /** Fired when the user confirms Download in the review phase (carrying the checkbox preference). */
  onConfirm?: ((opts: { dontAskAgain: boolean }) => void) | undefined;
  onOpenSources?: ((failed: readonly FailedPluginDownload[]) => void) | undefined;
  onConfigureWithAi?: ((failed: readonly FailedPluginDownload[]) => void) | undefined;
  onImportFile?: (() => void) | undefined;
  onClose: (opts?: { dontAskAgain: boolean }) => void;
}

export function PluginBatchInstallModal({
  inlinePortal = false,
  title,
  machineLabel,
  impactNote,
  dontAskLabel,
  onConfirm,
  onOpenSources,
  onConfigureWithAi,
  onImportFile,
  onClose,
  ...queue
}: PluginBatchInstallModalProps) {
  const words = S.plugins.installModel;
  const B = words.batch;
  const [expanded, setExpanded] = useState(true);
  const [dontAsk, setDontAsk] = useState(false);
  const { items, phase, states, percent, start, retryFailed, cancelItem, cancelAll } =
    useBatchQueue({
      ...queue,
      onReview: () => {
        setExpanded(true);
        setDontAsk(false);
      },
    });
  /** With `inlinePortal`, the panel is portalled here: inside the caller's own focus scope. */
  const hostRef = useRef<HTMLDivElement>(null);
  if (!queue.open || items.length === 0) return null;

  const machines = groupByMachine(items, machineLabel ?? words.thisServer);
  const several = machines.length > 1;
  const failed = failedDownloads(items, states);
  const count = (status: BatchItemStatus) =>
    items.filter((item) => states[batchItemKey(item)]?.status === status).length;
  const [done, queued, loading, cancelled] = [
    count("done"),
    count("queued"),
    count("loading"),
    count("cancelled"),
  ];
  const ordinal = Math.min(items.length, done + queued + loading + cancelled + 1);
  const withCancelled = (text: string) => (cancelled > 0 ? B.withCancelled(text, cancelled) : text);

  const said = {
    review: {
      status: "idle",
      head: title ?? B.headerReview(items.length),
      folded: B.foldedReview(items.length),
    },
    running: {
      status: "running",
      head: B.headerRunning(ordinal, items.length),
      folded: B.foldedRunning(ordinal, items.length),
    },
    done: {
      // Still to come elsewhere, else stopped when some of it was cancelled.
      status: queued + loading > 0 ? "pending" : cancelled > 0 ? "stopped" : "success",
      head: withCancelled(B.headerCompleted(done, queued, loading, items.length)),
      folded: withCancelled(B.foldedCompleted(done, queued, loading, items.length)),
    },
    failed: {
      status: "warning",
      head: withCancelled(B.headerFailed(failed.length)),
      folded: withCancelled(B.foldedFailed(failed.length)),
    },
  }[phase] as { status: RunStatus; head: string; folded: string };

  const close = () => onClose({ dontAskAgain: phase === "review" && dontAsk });
  const panel = (
    <FloatingPanel
      open
      onOpenChange={(open) => {
        if (open) return;
        if (phase === "running") setExpanded(false);
        else close();
      }}
    >
      <FloatingPanelContent
        {...(inlinePortal ? { container: hostRef } : {})}
        showCloseButton={false}
        resizable={expanded}
        // The page stays the reader's: the panel takes the focus only inside a dialog's focus
        // scope, where it would be out of reach otherwise, and gives it back on closing.
        initialFocus={inlinePortal}
        finalFocus={inlinePortal}
        aria-modal="false"
        aria-label={said.head}
        data-testid="batch-plugin-install-modal"
        data-phase={phase}
        data-expanded={expanded ? "true" : "false"}
        className={cn("h-auto", !expanded && "min-h-0 w-80")}
      >
        <FloatingPanelHeader className="gap-2">
          <div className="flex items-center gap-2">
            <StatusIcon status={said.status} className="size-4" />
            <div className="flex min-w-0 flex-1 flex-col">
              <FloatingPanelTitle className="truncate text-sm">
                {expanded ? said.head : said.folded}
              </FloatingPanelTitle>
              {expanded && (
                <FloatingPanelDescription className="truncate text-xs">
                  {phase !== "review"
                    ? `${percent}%`
                    : several
                      ? B.machinesCount(machines.length)
                      : machines[0]!.machineLabel}
                </FloatingPanelDescription>
              )}
            </div>
            {!expanded && phase !== "review" && (
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                {percent}%
              </span>
            )}
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-expanded={expanded}
                    aria-label={expanded ? B.fold : B.expand}
                    data-testid="batch-install-toggle-fold"
                    onClick={() => setExpanded(!expanded)}
                  />
                }
              >
                {expanded ? <ChevronDownIcon /> : <ChevronUpIcon />}
              </TooltipTrigger>
              <TooltipContent>{expanded ? B.fold : B.expand}</TooltipContent>
            </Tooltip>
          </div>
          {phase !== "review" ? (
            <Progress
              value={percent}
              aria-label={B.progressLabel(items.length)}
              data-testid="batch-install-progress"
            />
          ) : (
            !expanded && (
              <span role="status" data-testid="batch-install-progress" className="sr-only">
                {B.progressLabel(items.length)}
              </span>
            )
          )}
        </FloatingPanelHeader>

        {expanded && (
          <>
            <FloatingPanelBody className="flex flex-col gap-3" data-testid="batch-install-body">
              <div className="flex flex-col gap-3" data-testid="batch-install-list">
                {machines.map((machine) => (
                  <MachinePackages
                    key={machine.machineId}
                    machine={machine}
                    named={several}
                    phase={phase}
                    states={states}
                    onCancel={cancelItem}
                  />
                ))}
              </div>

              {/* For a source or a download that failed, not for a package that came down and
                  would not load. */}
              {phase === "failed" &&
                failed.some((f) => f.kind !== "load") &&
                (onOpenSources || onConfigureWithAi || onImportFile) && (
                  <Alert
                    variant="warning"
                    className="border-0 bg-transparent p-0"
                    data-testid="batch-install-failure-recovery"
                  >
                    <TriangleAlertIcon />
                    <AlertTitle>{B.failedRecommendTitle}</AlertTitle>
                    <AlertDescription className="flex flex-col gap-2">
                      {several && (
                        <span className="font-mono text-xs">
                          {machines
                            .filter((m) => failedDownloads(m.items, states).length > 0)
                            .map((m) => m.machineLabel)
                            .join(", ")}
                        </span>
                      )}
                      <span className="flex flex-wrap gap-1.5">
                        {onConfigureWithAi && (
                          <Button
                            size="sm"
                            data-testid="batch-failure-agent-config"
                            onClick={() => onConfigureWithAi(failed)}
                          >
                            {words.configureWithAi}
                          </Button>
                        )}
                        {onOpenSources && (
                          <Button
                            size="sm"
                            variant="outline"
                            data-testid="batch-failure-manual-config"
                            onClick={() => onOpenSources(failed)}
                          >
                            {words.sourcesSettings}
                          </Button>
                        )}
                        {onImportFile && (
                          <Button
                            size="sm"
                            variant="ghost"
                            data-testid="batch-failure-import-file"
                            onClick={onImportFile}
                          >
                            {words.importFromFile}
                          </Button>
                        )}
                      </span>
                    </AlertDescription>
                  </Alert>
                )}

              {phase === "review" && impactNote && (
                <Fold>
                  <FoldTrigger size="xs" className="text-muted-foreground">
                    {B.impactTitle}
                  </FoldTrigger>
                  <FoldContent keepMounted>
                    <p
                      className="pt-1 text-xs text-muted-foreground"
                      data-testid="batch-install-impact-note"
                    >
                      {impactNote}
                    </p>
                  </FoldContent>
                </Fold>
              )}
            </FloatingPanelBody>

            {phase === "review" ? (
              <FloatingPanelFooter>
                {dontAskLabel && (
                  <Label className="me-auto text-xs font-normal text-muted-foreground">
                    <Checkbox checked={dontAsk} onCheckedChange={setDontAsk} />
                    {dontAskLabel}
                  </Label>
                )}
                <div className="ms-auto flex items-center gap-2">
                  <Button size="sm" variant="outline" onClick={close}>
                    {S.common.cancel}
                  </Button>
                  <Button
                    size="sm"
                    data-testid="batch-install-confirm"
                    onClick={() => {
                      onConfirm?.({ dontAskAgain: dontAsk });
                      start();
                    }}
                  >
                    <DownloadIcon data-icon="inline-start" />
                    {B.startDownload(items.length)}
                  </Button>
                </div>
              </FloatingPanelFooter>
            ) : (
              <FloatingPanelFooter className="justify-end">
                {phase === "running" && (
                  <Button
                    size="sm"
                    variant="outline"
                    data-testid="batch-install-cancel-all"
                    onClick={cancelAll}
                  >
                    {B.cancelAll}
                  </Button>
                )}
                {phase === "failed" && (
                  <>
                    <Button size="sm" variant="outline" onClick={close}>
                      {S.common.close}
                    </Button>
                    <Button size="sm" data-testid="batch-install-retry" onClick={retryFailed}>
                      {B.retryFailed(failed.length)}
                    </Button>
                  </>
                )}
                {phase === "done" && (
                  <Button size="sm" onClick={close}>
                    {words.finish}
                  </Button>
                )}
              </FloatingPanelFooter>
            )}
          </>
        )}
      </FloatingPanelContent>
    </FloatingPanel>
  );

  return inlinePortal ? (
    <>
      <div ref={hostRef} />
      {panel}
    </>
  ) : (
    // It stands on while its page is left: a download goes on, and so do its progress and its cancel.
    <PageOverlaysProvider value={null}>{panel}</PageOverlaysProvider>
  );
}

/** One machine's packages, under its name and how far it has come when there are several. */
function MachinePackages({
  machine,
  named,
  phase,
  states,
  onCancel,
}: {
  machine: MachineGroup;
  named: boolean;
  phase: BatchPhase;
  states: BatchStates;
  onCancel: (key: string) => void;
}) {
  const B = S.plugins.installModel.batch;
  const stateOf = (item: BatchPluginItem) => states[batchItemKey(item)] ?? itemState("pending");
  const failed = failedDownloads(machine.items, states).length;
  const settled = machine.items.filter((item) => settledWell(stateOf(item).status)).length;
  return (
    <div className="flex flex-col gap-1.5" data-testid={`batch-machine-${machine.machineId}`}>
      {named && (
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="truncate font-medium">{machine.machineLabel}</span>
          <Badge variant={failed > 0 ? "warning" : "secondary"}>
            {phase === "review"
              ? B.machineCountBadge(machine.items.length)
              : failed > 0
                ? B.machineFailedBadge(failed)
                : `${settled}/${machine.items.length}`}
          </Badge>
        </div>
      )}
      <ItemGroup className="gap-0">
        {machine.items.map((item) => (
          <PackageRow
            key={batchItemKey(item)}
            item={item}
            state={stateOf(item)}
            phase={phase}
            onCancel={() => onCancel(batchItemKey(item))}
          />
        ))}
      </ItemGroup>
    </div>
  );
}

function PackageRow({
  item,
  state,
  phase,
  onCancel,
}: {
  item: BatchPluginItem;
  state: BatchItemState;
  phase: BatchPhase;
  onCancel: () => void;
}) {
  const B = S.plugins.installModel.batch;
  // Queued, or running on a server that can still stop it.
  const canCancel =
    phase === "running" &&
    (state.status === "pending" || (state.cancellable === true && state.cancelling !== true));
  const name = <SpecifierText specifier={item.specifier} />;
  return (
    <Item
      size="sm"
      className="px-0 py-1.5"
      data-testid={`batch-item-${item.specifier}`}
      data-machine-id={item.machineId ?? DEFAULT_MACHINE_ID}
      data-status={state.status}
    >
      <ItemContent className="min-w-0">
        <ItemTitle className="w-full min-w-0">
          <SpecifierHint title={item.title} specifier={item.specifier}>
            {item.onOpenPlugin !== undefined ? (
              <Button
                variant="link"
                size="xs"
                aria-label={item.specifier}
                className="min-w-0 shrink justify-start font-mono"
                onClick={item.onOpenPlugin}
              >
                {name}
              </Button>
            ) : item.pluginHref !== undefined ? (
              <Link
                href={item.pluginHref}
                aria-label={item.specifier}
                className="min-w-0 font-mono"
              >
                {name}
              </Link>
            ) : (
              <span tabIndex={0} className="min-w-0 font-mono">
                {name}
              </span>
            )}
          </SpecifierHint>
        </ItemTitle>
        {(item.reasons?.length ?? 0) > 0 && (
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-snug text-muted-foreground">
            {item.reasons!.map((reason) => (
              <Reason key={reason.kind} reason={reason} />
            ))}
          </div>
        )}
        {state.status === "failed" && state.error && (
          <ItemDescription className="line-clamp-none break-words">{state.error}</ItemDescription>
        )}
      </ItemContent>
      <ItemActions>
        <RowStatus state={state} phase={phase} version={item.version} />
        {canCancel && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={B.cancelItem}
                  data-testid={`batch-item-cancel-${item.specifier}`}
                  onClick={onCancel}
                />
              }
            >
              <XIcon />
            </TooltipTrigger>
            <TooltipContent>{B.cancelItem}</TooltipContent>
          </Tooltip>
        )}
      </ItemActions>
    </Item>
  );
}

/** On hover and focus: the plugin's name, and its package whole. */
function SpecifierHint({
  title,
  specifier,
  children,
}: {
  title: string;
  specifier: string;
  children: ReactElement;
}): ReactNode {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent className="flex-col items-start gap-0">
        {title && <span>{title}</span>}
        <span className="font-mono wrap-anywhere">{specifier}</span>
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * A package on one line: its own name, then its scope in quiet ink, so what is cut in a narrow
 * panel is the part the packages share.
 */
function SpecifierText({ specifier }: { specifier: string }) {
  const slash = specifier.startsWith("@") ? specifier.indexOf("/") : -1;
  return (
    <span className="block min-w-0 truncate text-start">
      {specifier.slice(slash + 1)}
      {slash > 0 && (
        <span className="font-normal text-muted-foreground"> {specifier.slice(0, slash)}</span>
      )}
    </span>
  );
}

function Reason({ reason }: { reason: PluginInstallReason }) {
  const B = S.plugins.installModel.batch;
  if (reason.kind === "update")
    return <span className="truncate font-mono">{B.reasonUpdate(reason.from, reason.to)}</span>;
  return (
    <span className="truncate">
      {reason.kind === "feature" && B.reasonForPrefix}
      {reason.label}
    </span>
  );
}

/** What has come over the wire so far; null before the first byte. */
function transferred(progress: DownloadProgress | null): string | null {
  if (progress === null) return null;
  const { received, total } = progress;
  if (total !== null && total > 0) return `${formatBytes(received)}/${formatBytes(total)}`;
  return received > 0 ? formatBytes(received) : null;
}

/** The end of a package's row: its version before the download, then its state in a word. */
function RowStatus({
  state,
  phase,
  version,
}: {
  state: BatchItemState;
  phase: BatchPhase;
  version: string | undefined;
}) {
  const words = S.plugins.installModel;
  const B = words.batch;
  if (state.status === "pending" && phase === "review") {
    return version !== undefined ? (
      <span className="font-mono text-xs text-muted-foreground">v{version}</span>
    ) : null;
  }
  const said: Record<BatchItemStatus, [RunStatus, string]> = {
    pending: ["pending", B.statusPending],
    running: [
      "running",
      state.cancelling === true
        ? words.cancelling
        : state.cancellable === false
          ? B.statusFinishing
          : (transferred(state.progress) ?? installStepWords(state.progress, state.stage, true)),
    ],
    done: ["success", B.statusDone],
    queued: ["pending", B.statusQueued],
    loading: ["running", B.statusLoading],
    cancelled: ["stopped", B.statusCancelled],
    failed: ["warning", B.statusFailed],
  };
  const [status, word] = said[state.status];
  return (
    <Status status={status} className="text-xs tabular-nums">
      {word}
    </Status>
  );
}
