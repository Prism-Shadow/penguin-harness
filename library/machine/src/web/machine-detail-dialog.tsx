/**
 * The Machine sheet: everything about one machine that its row leaves out, and every verb it
 * takes. Detail to inspect while the page stays in view, so a kit `Sheet` (Surfaces pattern,
 * rule 5), its parts in `Section`s as the kit's Section page writes a page's parts.
 *
 * - `SheetHeader`: the alias as `SheetTitle` (how this server reaches the machine is the
 *   Connection fact below, so no description repeats it), the state as a kit `Status` with the
 *   reason under it, and the installed
 *   version and this server's tag as outline `Badge`s.
 * - The actions under it, one primary at most (Update, or Enable when nothing is installed) in the
 *   default look, Start or Stop, Restart and Sync config in the outline look, and the rarer verbs —
 *   Configure SSH, Reinstall, Uninstall — in a "More actions" `DropdownMenu`. A verb that cannot
 *   run now stays in place, disabled, and one muted sentence under the row says why
 *   (Disabled and read-only pattern, rule 2), tied to each by `aria-describedby`.
 * - The last config sync as a `Status` line; what it could not carry as warning `Alert`s the
 *   person may close.
 * - Reconnection (`Section`), while the server brings a machine back or stopped trying: the retry
 *   status (retry-row.tsx), for how long, the last failure in full, and what the connection check
 *   found as an `ItemGroup` of checks, as the kit's System check block lists them.
 * - Progress (`Section`), while a job is queued or running and after one: its steps on a vertical
 *   `Stepper`; a job that finished well is one `Status` line; a failed job is a destructive `Alert`
 *   with Retry as its action (Degraded service pattern, rule 4), and, when installing again may
 *   mend it, a line pointing at Reinstall in More actions. The log folds under a `Collapsible`
 *   ("Show the log"), open while the job runs, with a `CopyButton` for the whole of it.
 * - Details (`Section`): the facts as a `DescriptionList`; the machine's own id with a
 *   `CopyButton` beside it.
 *
 * This server's own entry has the header and Details alone: it runs no jobs and takes no verbs.
 *
 * `MachineDetailBody` is a pure function of its props. The sheet around it adds the one read the
 * machines list does not carry: the host block (the list is the ssh config's aliases only).
 */
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";

import type {
  MachineInfo,
  MachineJob,
  SshHostResponse,
} from "@prismshadow/penguin-library-machine/contract";
import type { ToldFailure } from "@prismshadow/penguin-web/internal";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  CopyButton,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Item,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  LogView,
  LogViewContent,
  Section,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
  SheetTitle,
  Spinner,
  Status,
  StatusIcon,
  Stepper,
  StepperContent,
  StepperIndicator,
  StepperItem,
  StepperTitle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  type StepStatus,
} from "@prismshadow/penguin-kit";
import {
  ChevronDownIcon,
  CircleAlertIcon,
  EllipsisIcon,
  MinusIcon,
  RotateCcwIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import {
  api,
  dismissNotice,
  envOnlyNoticeId,
  skippedNoticeId,
  useNoticeDismissed,
  formatDateTime,
  formatRelativeShort,
  MENU_KEY,
  S,
  toldNode,
  type Tone,
} from "@prismshadow/penguin-web/internal";
import {
  machineConfigSyncFailure,
  machineJobFailure,
  machineReconnectFailure,
} from "./machine-failure-report";
import {
  configSyncView,
  envOnlyItems,
  jobView,
  machineChip,
  machineFacts,
  machineToolbar,
  reconnectView,
  skippedItems,
  type CheckLine,
  type ConfigSyncView,
  type Fact,
  type JobStep,
  type StepState,
  type ToolbarItem,
  type ToolbarVerb,
} from "./machine-detail-view";

import { outOfDate, readMachine, socketReading } from "./machines-view";
import { MachineStatus, machineName, retryStatus } from "./machine-card";
import { RetryRow } from "./retry-row";
import { type DialogPresenceProps } from "@prismshadow/penguin-library-workspace/web/dialog-presence";

/**
 * Everything the sheet can ask its page to do for the machine. `use` is the whole pipeline —
 * what Enable, Update and a failed job's Retry each run; `reinstall` the same pipeline with the
 * program installed whatever version it carries; `reconnect` the Retry while the server brings
 * the machine back, and `stopReconnecting` its Stop retrying.
 */
export type MachineVerb =
  Exclude<ToolbarVerb, "enable" | "update"> | "use" | "reconnect" | "stopReconnecting";

/** The page verb an action asks for. */
const VERB_OF: Record<ToolbarVerb, MachineVerb> = {
  enable: "use",
  update: "use",
  stop: "stop",
  start: "start",
  restart: "restart",
  syncConfig: "syncConfig",
  configure: "configure",
  reinstall: "reinstall",
  uninstall: "uninstall",
};

/** The verbs that live in "More actions", with their keys: rarer, or the one that removes the program. */
const MENU_VERBS: ReadonlyMap<ToolbarVerb, string> = new Map([
  ["configure", MENU_KEY.settings],
  ["reinstall", MENU_KEY.reload],
  ["uninstall", MENU_KEY.remove],
]);

/** A tone's ink on the kit's tokens, for a mark beside words that say the same. */
export const TONE_INK: Record<Tone, string> = {
  busy: "text-muted-foreground",
  attention: "text-warning",
  success: "text-success",
  link: "text-info",
  danger: "text-destructive",
  muted: "text-muted-foreground",
};

export interface MachineDetailBodyProps {
  machine: MachineInfo;
  /** The machine's job: queued, running, or its last finished one. */
  job: MachineJob | null;
  imageVersion: string | null;
  locale: "zh" | "en";
  /** The host block the alias names; null until read, or when the config has none this app can read. */
  host: SshHostResponse | null;
  /** The page's last error, repeated here because the sheet covers the notice that says it. */
  error: ReactNode;
  /** A request from this page is in flight: every verb waits for it. */
  busy: boolean;
  /** This server has no build to push, so an install has nothing to send. */
  noImage: boolean;
  /** The clock the reconnecting streak and the last check are measured from. */
  now?: number;
  /**
   * Whether the person closed the "keys from the environment" notice over what it names now:
   * shown when false (the default), hidden when true, and hidden while unknown (null), so a
   * closed notice never flashes in.
   */
  envOnlyDismissed?: boolean | null;
  /** Closes that notice; without it the notice has no close cross. */
  onDismissEnvOnly?: () => void;
  /** The same for the "models not synced to this machine" notice, over the refusals it lists. */
  skippedDismissed?: boolean | null;
  /** Closes that notice; without it the notice has no close cross. */
  onDismissSkipped?: () => void;
  /** A phone-wide sheet: the toolbar keeps only the primary verb as a button (`MachineActions`). */
  compact?: boolean;
  /**
   * Asks the page for a verb. The page may answer with the request's promise (the reconnect's
   * Retry does), which rejects when the server refused it.
   */
  onAct: (verb: MachineVerb) => void | Promise<void>;
}

/** One of the sheet's titled parts: a kit `Section`, its title an `h3` inside the sheet. */
export function DetailSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Section>
      <SectionHeader>
        <SectionTitle render={<h3 />}>{title}</SectionTitle>
      </SectionHeader>
      <SectionContent className="flex flex-col gap-3">{children}</SectionContent>
    </Section>
  );
}

/**
 * A path with a break opportunity after each separator, so one too long for its column wraps at a
 * directory rather than inside a name.
 */
function breakAtSeparators(path: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let start = 0;
  for (let at = 0; at < path.length; at++) {
    if (path[at] !== "/" && path[at] !== "\\") continue;
    parts.push(path.slice(start, at + 1), <wbr key={at} />);
    start = at + 1;
  }
  parts.push(path.slice(start));
  return parts;
}

/**
 * One fact as a `DescriptionListItem`: the value in the body ink — or muted when quiet — in the
 * code face for an identifier; what stands behind it in the muted ink after it (`aside`) or on a
 * line of its own under it (`note`); `after` beside it (the id's copy button).
 */
function FactRow({ fact, after }: { fact: Fact; after?: ReactNode }) {
  return (
    <DescriptionListItem>
      <DescriptionListTerm>{fact.label}</DescriptionListTerm>
      <DescriptionListDetails>
        <span className="inline-flex max-w-full flex-wrap items-center gap-x-2">
          <span className={cn(fact.quiet && "text-muted-foreground", fact.mono && "font-mono")}>
            {fact.key === "root" ? breakAtSeparators(fact.value) : fact.value}
          </span>
          {fact.aside !== undefined && <span className="text-muted-foreground">{fact.aside}</span>}
          {after}
        </span>
        {fact.note !== undefined && (
          <span className="block text-xs whitespace-pre-line text-muted-foreground">
            {fact.note}
          </span>
        )}
      </DescriptionListDetails>
    </DescriptionListItem>
  );
}

/** How the kit's stepper marks each step of the job. */
const STEP_STATUS: Record<StepState, StepStatus> = {
  done: "complete",
  current: "current",
  failed: "error",
  pending: "upcoming",
};

/**
 * The job's steps on a vertical kit `Stepper`, each marked done, current (a spinner), failed or to
 * come. `data-step` and `data-state` name each for whatever reads the markup.
 */
export function JobSteps({ steps }: { steps: readonly JobStep[] }) {
  return (
    <Stepper orientation="vertical">
      {steps.map((step) => (
        <StepperItem
          key={step.phase}
          status={STEP_STATUS[step.state]}
          data-step={step.phase}
          data-state={step.state}
        >
          <StepperIndicator>{step.state === "current" ? <Spinner /> : undefined}</StepperIndicator>
          <StepperContent>
            <StepperTitle>{step.name}</StepperTitle>
          </StepperContent>
        </StepperItem>
      ))}
    </Stepper>
  );
}

/**
 * The job's log behind a kit `Collapsible`, as the System check block folds its details: a ghost
 * "Show the log" button with its chevron, the `CopyButton` beside it while open, then the kit's
 * `LogView`. Open from the start while the job runs.
 */
export function LogFold({ job }: { job: MachineJob }) {
  const [open, setOpen] = useState(() => job.running);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <CollapsibleTrigger render={<Button variant="ghost" size="sm" className="group -ml-2" />}>
          {S.machines.detail.showLog}
          <ChevronDownIcon className="motion-chevron group-data-[panel-open]:rotate-180" />
        </CollapsibleTrigger>
        {open && (
          <Tooltip>
            <TooltipTrigger
              render={
                <CopyButton value={job.log.join("\n")} aria-label={S.machines.detail.copyLog} />
              }
            />
            <TooltipContent>{S.machines.detail.copyLog}</TooltipContent>
          </Tooltip>
        )}
      </div>
      <CollapsibleContent>
        <LogView>
          <LogViewContent
            lines={job.log}
            highlightLast={job.running}
            aria-label={S.machines.detail.logLabel}
            className="max-h-60"
          />
        </LogView>
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * What a connection check found, as the kit's System check block lists its checks: an `Item` per
 * check, its mark in `ItemMedia`, its sentence the title and ssh's own words the description.
 * `data-check` and `data-state` name each row for whatever reads the markup.
 */
function CheckList({ lines, alias }: { lines: readonly CheckLine[]; alias: string }) {
  return (
    <ItemGroup data-diagnosis={alias}>
      {lines.map((line) => {
        const Icon = line.glyph ?? MinusIcon;
        return (
          <Item
            key={line.id}
            size="xs"
            className="px-0"
            data-check={line.id}
            data-state={line.state}
          >
            <ItemMedia className={cn("[&_svg]:size-4", TONE_INK[line.tone])}>
              <Icon aria-hidden="true" />
            </ItemMedia>
            <ItemContent>
              <ItemTitle className={cn(line.state === "skip" && "text-muted-foreground")}>
                {line.text}
              </ItemTitle>
              {/* Not ItemDescription: it puts its words on a native title, a second hint. */}
              {line.detail !== null && (
                <span className="text-xs whitespace-pre-line text-muted-foreground">
                  {line.detail}
                </span>
              )}
            </ItemContent>
          </Item>
        );
      })}
    </ItemGroup>
  );
}

/** The id of the sentence that says why the disabled verbs wait, for their `aria-describedby`. */
const heldId = (machine: MachineInfo) => `machine-held-${machine.id}`;

/**
 * The verbs: the primary one in the default look, the frequent ones in the outline look, the rest
 * in "More actions". A request in flight disables every one; `note` says once why the disabled
 * ones wait. `data-verb` names each for whatever reads the markup.
 */
export function MachineActions({
  items,
  busy,
  note = null,
  describedBy,
  promoted = null,
  compact = false,
  onAct,
}: {
  items: readonly ToolbarItem[];
  busy: boolean;
  /** A menu verb that is the fix right now, shown as a button instead (Configure SSH when ssh refused the sign-in). */
  promoted?: ToolbarVerb | null;
  /** Phone width: every verb but the primary (and `promoted`) goes into "More actions". */
  compact?: boolean;
  note?: string | null;
  /** The id `note` takes, which the disabled verbs point at. */
  describedBy: string;
  onAct: (verb: MachineVerb) => void;
}) {
  // On a phone only the primary verb (and a promoted one) stays a button, so the row is one line
  // ("Update  ···") and the menu never wraps alone onto a second.
  const inMenu = (item: ToolbarItem) =>
    item.verb !== promoted && (MENU_VERBS.has(item.verb) || (compact && !item.primary));
  const shown = items.filter((item) => !inMenu(item));
  const menu = items.filter(inMenu);
  const held = (item: ToolbarItem) => busy || item.held !== null;
  const why = (item: ToolbarItem) =>
    item.held !== null && note !== null ? describedBy : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <div
        role="toolbar"
        aria-label={S.machines.detail.toolbar.label}
        className="flex flex-wrap items-center gap-2"
      >
        {shown.map((item) => (
          <Button
            key={item.verb}
            size="sm"
            variant={item.primary ? "default" : "outline"}
            data-verb={item.verb}
            disabled={held(item)}
            aria-describedby={why(item)}
            onClick={() => onAct(VERB_OF[item.verb])}
          >
            <item.icon />
            {item.label}
          </Button>
        ))}
        {menu.length > 0 && (
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger
                render={
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="shrink-0"
                        aria-label={S.machines.card.more}
                      />
                    }
                  />
                }
              >
                <EllipsisIcon />
              </TooltipTrigger>
              <TooltipContent>{S.machines.card.more}</TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="start">
              {menu.map((item) => (
                <MenuVerb key={item.verb} item={item} disabled={held(item)} onAct={onAct} />
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {note !== null && (
        <p id={describedBy} data-held="" className="text-xs text-muted-foreground">
          {note}
        </p>
      )}
    </div>
  );
}

/** One verb of "More actions"; Uninstall, which removes the program, after a rule and in red. */
function MenuVerb({
  item,
  disabled,
  onAct,
}: {
  item: ToolbarItem;
  disabled: boolean;
  onAct: (verb: MachineVerb) => void;
}) {
  const destructive = item.verb === "uninstall";
  return (
    <>
      {destructive && <DropdownMenuSeparator />}
      <DropdownMenuItem
        data-verb={item.verb}
        hotkey={MENU_VERBS.get(item.verb)}
        variant={destructive ? "destructive" : "default"}
        disabled={disabled}
        onClick={() => onAct(VERB_OF[item.verb])}
      >
        {item.label}
      </DropdownMenuItem>
    </>
  );
}

/** A failed job's words, with the report that names its step and ssh's reason, its words masked. */
function JobFailure({
  job,
  host,
  text,
}: {
  job: MachineJob;
  host: SshHostResponse | null;
  text: string;
}) {
  const told = machineJobFailure(job, host);
  return told === null ? text : toldNode(text, told);
}

/** The reconnecting streak's last failure, with the same report. */
function ReconnectFailure({
  machine,
  host,
  text,
}: {
  machine: MachineInfo;
  host: SshHostResponse | null;
  text: string;
}) {
  const told = machineReconnectFailure(machine, host);
  return told === null ? text : toldNode(text, told);
}

/** A warning alert the person may close: the close button as its `AlertAction`. */
function DismissibleAlert({
  title,
  onDismiss,
  children,
  ...marker
}: {
  title: string;
  onDismiss: (() => void) | undefined;
  children?: ReactNode;
  /** A `data-*` hook naming the alert for whatever reads the markup. */
  [hook: `data-${string}`]: string;
}) {
  return (
    <Alert variant="warning" {...marker}>
      <TriangleAlertIcon />
      <AlertTitle>{title}</AlertTitle>
      {children !== undefined && <AlertDescription>{children}</AlertDescription>}
      {onDismiss !== undefined && (
        <AlertAction>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={S.common.dismiss}
                  onClick={onDismiss}
                />
              }
            >
              <XIcon />
            </TooltipTrigger>
            <TooltipContent>{S.common.dismiss}</TooltipContent>
          </Tooltip>
        </AlertAction>
      )}
    </Alert>
  );
}

/**
 * The last config sync: one `Status` line — when it went through, or why it failed — and, when
 * it left anything behind, warning alerts saying what and why, each of which the person may
 * close: the model keys only this server's environment holds, back when another such key
 * appears, and the models the machine would not take, back when another model is refused or one
 * is refused for another reason.
 */
function ConfigSync({
  view,
  failure = null,
  envOnlyDismissed = false,
  onDismissEnvOnly,
  skippedDismissed = false,
  onDismissSkipped,
}: {
  view: ConfigSyncView;
  /** What a failed sync's report holds; null when it went through. */
  failure?: ToldFailure | null;
  envOnlyDismissed?: boolean | null;
  onDismissEnvOnly?: () => void;
  skippedDismissed?: boolean | null;
  onDismissSkipped?: () => void;
}) {
  const c = S.machines.detail.configSync;
  return (
    <>
      <Status
        status={view.ok ? "success" : "error"}
        data-config-sync={view.ok ? "ok" : "failed"}
        className="items-start"
      >
        <StatusIcon className="mt-0.5" />
        <span className="min-w-0 break-words whitespace-pre-line">
          {failure === null ? view.line : toldNode(view.line, failure)}
        </span>
      </Status>
      {view.envOnly && envOnlyDismissed === false && (
        <DismissibleAlert title={c.envOnly} onDismiss={onDismissEnvOnly} data-env-only="" />
      )}
      {view.skipped.length > 0 && skippedDismissed === false && (
        <DismissibleAlert title={c.skippedTitle} onDismiss={onDismissSkipped}>
          <ul data-skipped="" className="list-disc space-y-1 pl-5 text-wrap">
            {view.skipped.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </DismissibleAlert>
      )}
    </>
  );
}

export function MachineDetailBody({
  machine,
  job,
  imageVersion,
  locale,
  host,
  error,
  busy,
  noImage,
  now = Date.now(),
  envOnlyDismissed = false,
  onDismissEnvOnly,
  skippedDismissed = false,
  onDismissSkipped,
  compact = false,
  onAct,
}: MachineDetailBodyProps) {
  const m = S.machines;
  const d = m.detail;
  const reading = machine.local ? null : readMachine(machine, job, imageVersion);
  const behind = outOfDate(machine, imageVersion);
  const chip = machineChip(reading, imageVersion);
  const facts = machineFacts(machine, host, imageVersion, locale, now);
  const view = !machine.local && job !== null ? jobView(job) : null;
  const toolbar = machineToolbar(machine, job, imageVersion, noImage);
  const reconnect = machine.local ? null : reconnectView(machine, locale, now);
  const configSync = machine.local ? null : configSyncView(machine, locale, now);
  return (
    <div className="flex flex-col gap-6 pb-6">
      {error !== null && (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <MachineStatus state={chip.state} word={chip.word} variant="icon" className="text-sm" />
            {/* The version on offer is Details' to say, beside the installed one. */}
            {machine.installed !== null && (
              <Badge variant="outline">
                {behind && <TriangleAlertIcon className="text-warning" />}v
                {machine.installed.version}
              </Badge>
            )}
            {/* Only under a custom alias: otherwise the sheet's title already reads 本机 / This machine. */}
            {machine.local && machineName(machine) !== S.machines.card.local && (
              <Badge variant="outline">{m.localTitle}</Badge>
            )}
          </div>
          {chip.reason !== null && (
            <p className="text-xs whitespace-pre-line text-muted-foreground">{chip.reason}</p>
          )}
        </div>
        {toolbar.items.length > 0 && (
          <MachineActions
            items={toolbar.items}
            busy={busy}
            note={toolbar.sentence}
            describedBy={heldId(machine)}
            promoted={reading?.kind === "signInRefused" ? "configure" : null}
            compact={compact}
            onAct={onAct}
          />
        )}
        {configSync !== null && (
          <ConfigSync
            view={configSync}
            failure={machineConfigSyncFailure(machine, host)}
            envOnlyDismissed={envOnlyDismissed}
            {...(onDismissEnvOnly !== undefined ? { onDismissEnvOnly } : {})}
            skippedDismissed={skippedDismissed}
            {...(onDismissSkipped !== undefined ? { onDismissSkipped } : {})}
          />
        )}
      </div>

      {reconnect !== null && (
        <DetailSection title={d.reconnect.title}>
          {/* The row's retry status, at the sheet's size, with no reason: the last failure is said
              in full under it. A job moving on the machine decides first, so the presses wait. */}
          <RetryRow
            {...retryStatus(reconnect.status, {
              onRetry: () => onAct("reconnect"),
              onStop: () => onAct("stopReconnecting"),
              held: busy || (job !== null && (job.queued || job.running)),
              size: "sm",
              reason: null,
            })}
          />
          <p className="text-xs text-muted-foreground">{d.reconnect.lasting(reconnect.lasting)}</p>
          <DescriptionList>
            {reconnect.lastError !== null && (
              <DescriptionListItem>
                <DescriptionListTerm>{d.reconnect.lastError}</DescriptionListTerm>
                <DescriptionListDetails className="whitespace-pre-line">
                  <ReconnectFailure machine={machine} host={host} text={reconnect.lastError} />
                  {reconnect.detail !== null && (
                    <span data-said="ssh" className="block text-muted-foreground">
                      {reconnect.detail}
                    </span>
                  )}
                </DescriptionListDetails>
              </DescriptionListItem>
            )}
          </DescriptionList>
          {reconnect.check !== null && (
            <div className="flex flex-col gap-1">
              <p className="text-xs text-muted-foreground">{d.reconnect.checked}</p>
              <CheckList lines={reconnect.check} alias={machine.alias} />
            </div>
          )}
        </DetailSection>
      )}

      {view !== null && job !== null && (
        <DetailSection title={d.progress}>
          {view.kind === "queued" && <Status status="pending">{m.queued}</Status>}
          {view.kind === "done" && <Status status="success">{d.lastJobDone}</Status>}
          {view.kind !== "done" && <JobSteps steps={view.steps} />}
          {view.kind === "failed" && (
            <Alert variant="destructive">
              <CircleAlertIcon />
              <AlertTitle>{m.failedAt(view.stepName)}</AlertTitle>
              <AlertDescription className="text-wrap whitespace-pre-line">
                <p>
                  <JobFailure job={job} host={host} text={view.message} />
                </p>
                {view.detail !== null && <p data-said="ssh">{view.detail}</p>}
                {/* Reinstall stays More actions' own: where installing again may mend it, one
                    line points there. */}
                {view.canReplaceProgram && <p data-reinstall-hint="">{d.reinstallHint}</p>}
              </AlertDescription>
              <AlertAction>
                <Button
                  size="sm"
                  variant="outline"
                  data-verb="retry"
                  disabled={busy}
                  onClick={() => onAct("use")}
                >
                  <RotateCcwIcon />
                  {d.retry}
                </Button>
              </AlertAction>
            </Alert>
          )}
          {/* What the server's own connection check found after the failure: the explanation. */}
          {view.kind === "failed" && view.check !== null && (
            <div className="flex flex-col gap-1">
              <p className="text-xs text-muted-foreground">{m.check.title}</p>
              {view.check.kind === "running" ? (
                <Status status="running">{d.checking}</Status>
              ) : (
                <CheckList lines={view.check.lines} alias={machine.alias} />
              )}
            </div>
          )}
          {job.log.length > 0 && <LogFold job={job} />}
        </DetailSection>
      )}

      <DetailSection title={d.facts}>
        <DescriptionList>
          {[...facts.left, ...facts.right].map((fact) => (
            <FactRow key={fact.key} fact={fact} />
          ))}
          <MachineSocketRow machine={machine} locale={locale} />
          {/* The machine's own id is a detail you go looking for: it closes the list, with its copy
              button (Disabled and read-only pattern, rule 5). */}
          {facts.id !== null && (
            <FactRow
              fact={facts.id}
              after={
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <CopyButton
                        size="icon-xs"
                        value={facts.id.value}
                        aria-label={d.copyMachineId}
                      />
                    }
                  />
                  <TooltipContent>{d.copyMachineId}</TooltipContent>
                </Tooltip>
              }
            />
          )}
        </DescriptionList>
      </DetailSection>
    </div>
  );
}

/**
 * The sheet itself, titled with the machine's alias. `hostEpoch` moves when the page saves the
 * ssh host's form, so Details reads the block again.
 */
/** The kit's phone breakpoint (useIsMobile's), read without assuming a window that has matchMedia. */
const PHONE_QUERY = "(max-width: 767px)";
function usePhoneWidth(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      if (typeof window.matchMedia !== "function") return () => undefined;
      const query = window.matchMedia(PHONE_QUERY);
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => typeof window.matchMedia === "function" && window.matchMedia(PHONE_QUERY).matches,
    () => false,
  );
}

export function MachineDetailDialog({
  projectId,
  hostEpoch,
  onClose,
  open = true,
  onOpenChangeComplete,
  ...body
}: Omit<MachineDetailBodyProps, "host"> & {
  projectId: string;
  hostEpoch: number;
  onClose: () => void;
} & DialogPresenceProps) {
  const { alias, local } = body.machine;
  const [host, setHost] = useState<SshHostResponse | null>(null);
  // The "keys from this server's environment" notice, closed per account and per machine over
  // the keys it names, and the "models not synced" one, per account, machine and Project over
  // the refusals it lists (lib/notice-dismissals.ts).
  const envOnly = envOnlyItems(body.machine);
  const envOnlyId = envOnlyNoticeId(body.machine.id);
  const envOnlyDismissed = useNoticeDismissed(envOnlyId, envOnly);
  const skipped = skippedItems(body.machine);
  const skippedId = skippedNoticeId(body.machine.id, projectId);
  const skippedDismissed = useNoticeDismissed(skippedId, skipped);
  useEffect(() => {
    setHost(null);
    if (local) return;
    let cancelled = false;
    api.getSshHost(projectId, alias).then(
      (found) => {
        if (!cancelled) setHost(found);
      },
      // A block that lives in an included file, or none at all: Details names the alias alone.
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [projectId, alias, local, hostEpoch]);
  // The reconnecting streak and the last check are said against the clock, read as each render
  // happens, and the clock moving on its own redraws it now and then.
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((tick) => tick + 1), 15_000);
    return () => clearInterval(timer);
  }, []);
  const compact = usePhoneWidth();
  const d = S.machines.detail;
  return (
    <Sheet
      open={open}
      onOpenChangeComplete={onOpenChangeComplete}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent side="right" className="w-full sm:max-w-xl">
        <SheetHeader>
          <SheetTitle className="break-all">{machineName(body.machine)}</SheetTitle>
        </SheetHeader>
        {/* The one scroller: the title and the close button stay while the facts scroll. */}
        <SheetBody>
          <MachineDetailBody
            {...body}
            compact={compact}
            host={host}
            now={Date.now()}
            envOnlyDismissed={envOnlyDismissed}
            onDismissEnvOnly={() => dismissNotice(envOnlyId, envOnly)}
            skippedDismissed={skippedDismissed}
            onDismissSkipped={() => dismissNotice(skippedId, skipped)}
          />
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

/** The socket this server holds to the machine, as a Details row; none when it reported none. */
export function MachineSocketRow({
  machine,
  locale,
}: {
  machine: MachineInfo;
  locale: "zh" | "en";
}) {
  const socket = socketReading(machine);
  if (socket === null) return null;
  const ink =
    socket.tone === "attention" || socket.tone === "danger" ? TONE_INK[socket.tone] : undefined;
  return (
    <DescriptionListItem>
      <DescriptionListTerm>{S.machines.detailSocket}</DescriptionListTerm>
      <DescriptionListDetails>
        {/* The exact instant is the line's hover, on a `time`. */}
        <Tooltip>
          <TooltipTrigger render={<time dateTime={socket.since} />}>
            {ink !== undefined && (
              <TriangleAlertIcon aria-hidden className={cn("me-1 inline size-3.5", ink)} />
            )}
            {`${socket.label} · ${formatRelativeShort(socket.since, locale)}`}
            {socket.detail === null ? null : ` · ${socket.detail}`}
          </TooltipTrigger>
          <TooltipContent>{formatDateTime(socket.since)}</TooltipContent>
        </Tooltip>
      </DescriptionListDetails>
    </DescriptionListItem>
  );
}

/** The socket row on its own list, as the page's tests and older callers read it. */
export function MachineSocketDetails({
  machine,
  locale,
}: {
  machine: MachineInfo;
  locale: "zh" | "en";
}) {
  if (socketReading(machine) === null) return null;
  return (
    <DescriptionList>
      <MachineSocketRow machine={machine} locale={locale} />
    </DescriptionList>
  );
}
