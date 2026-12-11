/**
 * The Machine dialog: everything about one machine that its card leaves out, and every verb it
 * takes, on the kit.
 *
 * - The header: a tile, the state as one badge — one plain word, the reason behind it on the
 *   badge's hover — the installed version and this server's tag as badges too, and one line saying
 *   how this server reaches the machine.
 * - The toolbar, right under it: every verb in one row of buttons, as a file manager lays out its
 *   commands — Update while the machine carries another build (Enable when nothing is installed),
 *   Stop or Start its server, Restart it, Sync config while it is connected on this server's
 *   build, Configure SSH, Reinstall, Uninstall. A verb that cannot run now stays in place, greyed,
 *   and ONE muted sentence under the row says why.
 * - Under the toolbar, one quiet line on the last config sync — when, or why it failed — and
 *   warning alerts, each of which the person may close, saying what it could not carry: models
 *   keyed from this server's environment, and models the machine would not take.
 * - Reconnection, while the server brings a machine it keeps connected back or has stopped trying:
 *   the retry row (retry-row.tsx), for how long, the last failure in full — and what the
 *   connection check found, once the server ran it after failures in a row.
 * - Progress, while a job is queued or running and after one: its own steps one per line, each
 *   marked done, current, failed or still to come; a job that finished well is a single quiet
 *   line. The log is folded underneath, open while the job runs, with a copy button for the whole
 *   of it. A failed job says at which step and why, what the connection check the server ran
 *   afterwards found, and offers Retry — and, when installing again may mend it, points at the
 *   toolbar's Reinstall in one muted line: one way to reinstall, not a second button.
 * - Details: the facts, each label led by its icon — how the machine is reached, the address its
 *   ssh alias names, the data directory; the server over there (with ssh's own words under it
 *   when it is out of reach), the last check, the build it carries — and last, quiet, the
 *   machine's own id with a copy button.
 *
 * This server's own entry has the header and Details alone: it runs no jobs and takes no verbs.
 *
 * No hint sits on words already on screen: the hints here sit on marks without words — the
 * badge's reason, the copy buttons, the socket line's exact time.
 *
 * `MachineDetailBody` is a pure function of its props. The dialog around it adds the one read the
 * machines list does not carry: the host block (the list is the ssh config's aliases only).
 */
import { useEffect, useState, type ReactNode } from "react";

import type {
  MachineInfo,
  MachineJob,
  SshHostResponse,
} from "@prismshadow/penguin-library-machine/contract";
import type { ToldFailure } from "@prismshadow/penguin-ui";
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
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  LogView,
  LogViewContent,
  MetaLine,
  MetaLineItem,
  Section,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import {
  CheckIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CircleXIcon,
  HourglassIcon,
  RotateCcwIcon,
  ServerIcon,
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
import { MachineStateBadge, retryStatus } from "./machine-card";
import { RetryRow } from "./retry-row";

/**
 * Everything the dialog can ask its page to do for the machine. `use` is the whole pipeline —
 * what Enable, Update and a failed job's Retry each run; `reinstall` the same pipeline with the
 * program installed whatever version it carries; `reconnect` the Retry while the server brings
 * the machine back, and `stopReconnecting` its Stop retrying.
 */
export type MachineVerb =
  Exclude<ToolbarVerb, "enable" | "update"> | "use" | "reconnect" | "stopReconnecting";

/** The page verb a toolbar button asks for. */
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
  /** The page's last error, repeated here because the dialog covers the notice that says it. */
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
  /**
   * Asks the page for a verb. The page may answer with the request's promise (the reconnect's
   * Retry does), which rejects when the server refused it.
   */
  onAct: (verb: MachineVerb) => void | Promise<void>;
}

/** One of the dialog's titled parts: a kit `Section`, its title an `h3` inside the dialog. */
export function DetailSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Section>
      <SectionHeader>
        <SectionTitle render={<h3 />}>{title}</SectionTitle>
      </SectionHeader>
      <SectionContent>{children}</SectionContent>
    </Section>
  );
}

/** The header's tile: the server icon on a muted square. Decorative — the title names the machine. */
function MachineTile() {
  return (
    <span
      aria-hidden="true"
      className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"
    >
      <ServerIcon className="size-5" />
    </span>
  );
}

/**
 * The width every fact label takes, per language: the longest label there, with its icon. Each
 * list sizes its own label column, so a shared floor is what lines the lists up — the two columns
 * when a phone stacks them, and the id row under the first column.
 */
const FACT_LABEL_WIDTH: Record<"zh" | "en", string> = {
  zh: "min-w-[6em]",
  en: "min-w-[8.5em]",
};

/** A list of facts: the label column a step closer to its values than the kit's default. */
const FACT_LIST = "gap-x-4 gap-y-1.5 tabular-nums";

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
 * One fact: the label muted with its icon, the value semibold — the part that is read — or muted
 * when quiet; `after` stands beside the value (the id's copy button). What stands behind the value
 * is said in the muted ink: the aside after it on a kit `MetaLine`, and the note on a line of its
 * own under it, its own line breaks kept.
 */
function FactRow({
  fact,
  labelWidth,
  after,
}: {
  fact: Fact;
  labelWidth: string;
  after?: ReactNode;
}) {
  const Icon = fact.icon;
  const value = (
    <span
      className={cn(fact.quiet ? "text-muted-foreground" : "font-semibold", fact.mono && "font-mono")}
    >
      {fact.key === "root" ? breakAtSeparators(fact.value) : fact.value}
    </span>
  );
  return (
    <DescriptionListItem>
      <DescriptionListTerm className={cn("inline-flex items-start gap-1.5", labelWidth)}>
        <Icon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/70" />
        {fact.label}
      </DescriptionListTerm>
      <DescriptionListDetails>
        {after !== undefined ? (
          <span className="inline-flex items-center gap-1">
            {value}
            {after}
          </span>
        ) : fact.aside !== undefined ? (
          <MetaLine className="text-sm">
            <MetaLineItem className="text-foreground">{value}</MetaLineItem>
            <MetaLineItem>{fact.aside}</MetaLineItem>
          </MetaLine>
        ) : (
          value
        )}
        {fact.note !== undefined && (
          <span className="block text-xs whitespace-pre-line text-muted-foreground">
            {fact.note}
          </span>
        )}
      </DescriptionListDetails>
    </DescriptionListItem>
  );
}

/** Each step's mark, drawn in a box of one size so the names line up whatever the mark. */
function StepMark({ step }: { step: JobStep }) {
  switch (step.state) {
    case "done":
      return <CheckIcon aria-hidden="true" className="size-4 text-muted-foreground" />;
    case "current":
      return <Spinner aria-label={step.name} className="size-4 text-muted-foreground" />;
    case "failed":
      return <CircleXIcon aria-hidden="true" className="size-4 text-destructive" />;
    case "pending":
      return <span aria-hidden="true" className="size-1.5 rounded-full bg-muted-foreground/40" />;
  }
}

/** The step's name in its ink: a failed step's words stay in the body ink — only its mark is red. */
const STEP_INK: Record<StepState, string> = {
  done: "text-muted-foreground",
  current: "text-foreground",
  failed: "text-foreground",
  pending: "text-muted-foreground/70",
};

/** The job's steps, one per line, each marked by where the job stands. */
export function JobSteps({ steps }: { steps: readonly JobStep[] }) {
  return (
    <ol className="space-y-1.5 text-sm">
      {steps.map((step) => (
        <li
          key={step.phase}
          data-step={step.phase}
          data-state={step.state}
          aria-current={step.state === "current" ? "step" : undefined}
          className="flex items-center gap-2"
        >
          <span className="inline-flex size-4 shrink-0 items-center justify-center">
            <StepMark step={step} />
          </span>
          <span className={STEP_INK[step.state]}>{step.name}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * The job's log behind a fold (kit `Collapsible`): a row naming itself with a chevron, over the
 * kit's `LogView`. Open from the start while the job runs; closed or opened, it stays so while the
 * dialog is open. Open, the whole log copies from the button beside the row.
 */
export function LogFold({ job }: { job: MachineJob }) {
  const [open, setOpen] = useState(() => job.running);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="mt-3 border-t pt-2">
      <div className="flex min-h-7 items-center justify-between gap-2">
        {/* A quiet row, not a button's look: open, it keeps no pressed fill. */}
        <CollapsibleTrigger className="inline-flex items-center gap-1 rounded-sm text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5">
          <ChevronRightIcon
            aria-hidden="true"
            className={cn(open && "rotate-90")}
          />
          {S.machines.detail.showLog}
        </CollapsibleTrigger>
        {open && (
          <Tooltip>
            <TooltipTrigger
              render={
                <CopyButton
                  value={job.log.join("\n")}
                  aria-label={S.machines.detail.copyLog}
                />
              }
            />
            <TooltipContent>{S.machines.detail.copyLog}</TooltipContent>
          </Tooltip>
        )}
      </div>
      <CollapsibleContent className="pt-2">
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

/** A check line's mark: a check, a triangle, a cross, or a quiet dot for one not asked. */
function CheckMark({ line }: { line: CheckLine }) {
  if (line.glyph === null) {
    return <span aria-hidden="true" className="size-1.5 rounded-full bg-muted-foreground/40" />;
  }
  const Icon = line.glyph;
  return <Icon aria-hidden="true" className={cn("size-4", TONE_INK[line.tone])} />;
}

/**
 * One check's line: its mark in a box of one size — only the mark takes the hue — then its
 * sentence, and ssh's own words under it in the muted ink. `data-check` and `data-state` name it
 * for whatever reads the markup.
 */
function CheckRow({ line }: { line: CheckLine }) {
  return (
    <li data-check={line.id} data-state={line.state} className="flex items-start gap-2">
      <span className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center">
        <CheckMark line={line} />
      </span>
      <span className="min-w-0">
        <span className={line.state === "skip" ? "text-muted-foreground" : "text-foreground"}>
          {line.text}
        </span>
        {line.detail !== null && (
          <span className="mt-0.5 block text-xs break-words whitespace-pre-line text-muted-foreground">
            {line.detail}
          </span>
        )}
      </span>
    </li>
  );
}

/** The check lines as a list: each line's mark and sentence, ssh's own words under a sign-in that failed. */
function CheckList({ lines, alias }: { lines: readonly CheckLine[]; alias: string }) {
  return (
    <ul className="space-y-2 text-sm" data-diagnosis={alias}>
      {lines.map((line) => (
        <CheckRow key={line.id} line={line} />
      ))}
    </ul>
  );
}

/**
 * The toolbar: the verbs in one row of buttons — the primary one in the kit's default look, the
 * rest ghosts, a request in flight greying every one — each asking the page for its verb, and
 * `note`, the one sentence saying why the greyed verbs wait, under it.
 */
export function MachineToolbar({
  items,
  busy,
  note = null,
  onAct,
}: {
  items: readonly ToolbarItem[];
  busy: boolean;
  note?: string | null;
  onAct: (verb: MachineVerb) => void;
}) {
  return (
    <>
      <div
        role="toolbar"
        aria-label={S.machines.detail.toolbar.label}
        className="-mx-1 flex flex-wrap items-center gap-1"
      >
        {items.map((item) => (
          <Button
            key={item.verb}
            size="sm"
            variant={item.primary ? "default" : "ghost"}
            data-verb={item.verb}
            disabled={busy || item.held !== null}
            onClick={() => onAct(VERB_OF[item.verb])}
          >
            <item.icon aria-hidden="true" />
            {item.label}
          </Button>
        ))}
      </div>
      {note !== null && (
        <p data-held="" className="mt-1.5 text-xs text-muted-foreground">
          {note}
        </p>
      )}
    </>
  );
}

/** A failed job's line, with the report that names its step and ssh's reason, its words masked. */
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

/** A warning alert the person may close: the cross in its action slot when `onDismiss` is given. */
function DismissibleAlert({
  title,
  onDismiss,
  children,
}: {
  title?: string;
  onDismiss: (() => void) | undefined;
  children: ReactNode;
}) {
  return (
    <Alert variant="warning" className="mt-3">
      <TriangleAlertIcon />
      {/* The cross stays beside the first line at every width (the kit moves an action under a
          narrow alert's words; a lone cross there reads as stray). */}
      {title !== undefined && (
        <AlertTitle className={cn(onDismiss !== undefined && "col-[2/3]")}>{title}</AlertTitle>
      )}
      {/* Without a title the words take the first row beside the cross (the kit's description
          spans to the end, under the action); a list keeps its lines as long as they go. */}
      <AlertDescription
        className={cn(
          "text-wrap",
          title === undefined && onDismiss !== undefined && "col-[2/3] row-start-1",
        )}
      >
        {children}
      </AlertDescription>
      {onDismiss !== undefined && (
        <AlertAction className="col-[-2/-1] row-start-1 my-[-0.125rem] max-w-none justify-self-end">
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
 * The last config sync: one quiet line — a check, or the destructive cross on a failure, beside
 * the words — and, when the sync left anything behind, warning alerts saying what and why, each
 * of which the person may close: the model keys only this server's environment holds, back when
 * another such key appears, and the models the machine would not take, back when another model is
 * refused or one is refused for another reason.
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
      <p
        data-config-sync={view.ok ? "ok" : "failed"}
        className="mt-1.5 flex items-start gap-1.5 text-xs text-muted-foreground"
      >
        {view.ok ? (
          <CheckIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
        ) : (
          <CircleXIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-destructive" />
        )}
        <span className="min-w-0 break-words whitespace-pre-line">
          {failure === null ? view.line : toldNode(view.line, failure)}
        </span>
      </p>
      {view.envOnly && envOnlyDismissed === false && (
        <DismissibleAlert onDismiss={onDismissEnvOnly}>
          <span data-env-only="">{c.envOnly}</span>
        </DismissibleAlert>
      )}
      {view.skipped.length > 0 && skippedDismissed === false && (
        <DismissibleAlert title={c.skippedTitle} onDismiss={onDismissSkipped}>
          <ul data-skipped="" className="mt-1 list-disc space-y-1 pl-5 break-words">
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
  const labelWidth = FACT_LABEL_WIDTH[locale];
  return (
    <div className="space-y-6">
      {error !== null && (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div className="space-y-3">
        <div className="flex items-start gap-3">
          <MachineTile />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <MachineStateBadge state={chip.state} word={chip.word} reason={chip.reason} />
              {/* The version on offer is Details' to say, beside the installed one. */}
              {machine.installed !== null && (
                <Badge variant={behind ? "warning" : "outline"}>v{machine.installed.version}</Badge>
              )}
              {machine.local && <Badge variant="outline">{m.localTitle}</Badge>}
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              {machine.local ? d.describeLocal : d.describeRemote(machine.alias)}
            </p>
          </div>
        </div>
        {toolbar.items.length > 0 && (
          <div>
            {/* Why the greyed verbs wait, once, in words — never on a hover the reader has to find. */}
            <MachineToolbar
              items={toolbar.items}
              busy={busy}
              note={toolbar.sentence}
              onAct={onAct}
            />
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
        )}
      </div>

      {reconnect !== null && (
        <DetailSection title={d.reconnect.title}>
          {/* The card's retry row, at the dialog's size, with no reason: the last failure is said in
              full under it. A job moving on the machine decides first, so the presses wait for it. */}
          <RetryRow
            {...retryStatus(reconnect.status, {
              onRetry: () => onAct("reconnect"),
              onStop: () => onAct("stopReconnecting"),
              held: busy || (job !== null && (job.queued || job.running)),
              size: "sm",
              reason: null,
            })}
          />
          <p className="mt-1 text-xs text-muted-foreground">{d.reconnect.lasting(reconnect.lasting)}</p>
          {/* Its label on a line of its own: a failure that holds a colon of its own would read as
              two labels in a row after "Last failure:". */}
          {reconnect.lastError !== null && (
            <div className="mt-2">
              <p className="mb-1 text-xs text-muted-foreground">{d.reconnect.lastError}</p>
              <p className="text-sm break-words whitespace-pre-line">
                <ReconnectFailure machine={machine} host={host} text={reconnect.lastError} />
              </p>
            </div>
          )}
          {reconnect.detail !== null && (
            <p data-said="ssh" className="mt-1 text-xs break-words text-muted-foreground">
              {reconnect.detail}
            </p>
          )}
          {reconnect.check !== null && (
            <div className="mt-3">
              <p className="mb-2 text-xs text-muted-foreground">{d.reconnect.checked}</p>
              <CheckList lines={reconnect.check} alias={machine.alias} />
            </div>
          )}
        </DetailSection>
      )}

      {view !== null && job !== null && (
        <DetailSection title={d.progress}>
          {view.kind === "queued" && (
            <p className="mb-2 flex items-center gap-1.5 text-sm text-muted-foreground">
              <HourglassIcon aria-hidden="true" className="size-3.5 text-warning" />
              {m.queued}
            </p>
          )}
          {view.kind !== "done" && <JobSteps steps={view.steps} />}
          {view.kind === "done" && (
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <CheckIcon aria-hidden="true" className="size-3.5" />
              {d.lastJobDone}
            </p>
          )}
          {/* Line by line: an installer's refusal is the program's own error over its own line. */}
          {view.kind === "failed" && (
            <p className="mt-3 text-sm break-words whitespace-pre-line">
              <JobFailure
                job={job}
                host={host}
                text={d.failedAtStep(view.stepName, view.message)}
              />
            </p>
          )}
          {view.kind === "failed" && view.detail !== null && (
            <p data-said="ssh" className="mt-1 text-xs break-words text-muted-foreground">
              {view.detail}
            </p>
          )}
          {/* What the server's own connection check found after the failure: the explanation. */}
          {view.kind === "failed" && view.check !== null && (
            <div className="mt-3">
              <p className="mb-2 text-xs text-muted-foreground">{m.check.title}</p>
              {view.check.kind === "running" ? (
                <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <Spinner aria-hidden="true" role={undefined} className="size-3.5" />
                  {d.checking}
                </p>
              ) : (
                <CheckList lines={view.check.lines} alias={machine.alias} />
              )}
            </div>
          )}
          {/* A failed job's way out sits under what went wrong, and only here. Reinstall stays
              the toolbar's: where installing again may mend it, one line points there. */}
          {view.kind === "failed" && (
            <div className="mt-3">
              <Button size="sm" data-verb="retry" disabled={busy} onClick={() => onAct("use")}>
                <RotateCcwIcon aria-hidden="true" />
                {d.retry}
              </Button>
              {view.canReplaceProgram && (
                <p data-reinstall-hint="" className="mt-1.5 text-xs text-muted-foreground">
                  {d.reinstallHint}
                </p>
              )}
            </div>
          )}
          {job.log.length > 0 && <LogFold job={job} />}
        </DetailSection>
      )}

      <DetailSection title={d.facts}>
        {/* Two columns from sm up — where the machine is, and how it stands — the first wider,
            since paths live there, the second wide enough that a port or a version note stays
            on one line. One column on a phone. */}
        <div className="grid items-start gap-x-6 gap-y-1.5 sm:grid-cols-[minmax(0,5fr)_minmax(0,4fr)]">
          <DescriptionList className={FACT_LIST}>
            {facts.left.map((fact) => (
              <FactRow key={fact.key} fact={fact} labelWidth={labelWidth} />
            ))}
          </DescriptionList>
          <DescriptionList className={FACT_LIST}>
            {facts.right.map((fact) => (
              <FactRow key={fact.key} fact={fact} labelWidth={labelWidth} />
            ))}
          </DescriptionList>
        </div>
        <MachineSocketDetails machine={machine} locale={locale} />

        {/* The machine's own id is a detail you go looking for: it closes the section, quiet,
            with its copy button. */}
        {facts.id !== null && (
          <DescriptionList className={cn(FACT_LIST, "mt-2")}>
            <FactRow
              fact={facts.id}
              labelWidth={labelWidth}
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
          </DescriptionList>
        )}
      </DetailSection>
    </div>
  );
}

/**
 * The dialog itself: titled with the machine's alias, as wide as the model dialogs — Details
 * holds two columns of label and value side by side. `hostEpoch` moves when the page saves the
 * ssh host's form, so Details reads the block again.
 */
export function MachineDetailDialog({
  projectId,
  hostEpoch,
  onClose,
  ...body
}: Omit<MachineDetailBodyProps, "host"> & {
  projectId: string;
  hostEpoch: number;
  onClose: () => void;
}) {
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
  // happens — a stamp the server wrote a moment after the dialog opened is not in the future —
  // and the clock moving on its own redraws it now and then.
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((tick) => tick + 1), 15_000);
    return () => clearInterval(timer);
  }, []);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="break-all">{alias}</DialogTitle>
        </DialogHeader>
        <MachineDetailBody
          {...body}
          host={host}
          now={Date.now()}
          envOnlyDismissed={envOnlyDismissed}
          onDismissEnvOnly={() => dismissNotice(envOnlyId, envOnly)}
          skippedDismissed={skippedDismissed}
          onDismissSkipped={() => dismissNotice(skippedId, skipped)}
        />
      </DialogContent>
    </Dialog>
  );
}

/** The socket held to this machine, independent of its server/process status. */
export function MachineSocketDetails({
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
    <DescriptionList className={cn(FACT_LIST, "mt-2")}>
      <DescriptionListItem>
        <DescriptionListTerm>{S.machines.detailSocket}</DescriptionListTerm>
        <DescriptionListDetails>
          {/* The exact instant is not on screen: it is the line's hover, on a `time`. */}
          <Tooltip>
            <TooltipTrigger
              render={<time dateTime={socket.since} className={cn("cursor-default", ink)} />}
            >
              {`${socket.label} · ${formatRelativeShort(socket.since, locale)}`}
              {socket.detail === null ? null : ` · ${socket.detail}`}
            </TooltipTrigger>
            <TooltipContent>{formatDateTime(socket.since)}</TooltipContent>
          </Tooltip>
        </DescriptionListDetails>
      </DescriptionListItem>
    </DescriptionList>
  );
}
