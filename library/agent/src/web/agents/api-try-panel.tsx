/**
 * The API tab's Try it card, for the Project owner: a prompt box whose Run turns into Stop, and
 * under it the output a program would receive. Run sends one real API run through the try route
 * — the owner's sign-in in place of a key, the runs route's handler behind it.
 *
 * The output is one log box in two views, switched in its header beside the Session the run
 * named: Rendered, one numbered row per message or record, labelled by its `payload.type` — a
 * message's `partial_*` fragments merged into the content they add up to, the answer included —
 * and Raw, the kit's log view with one numbered line per `data:` payload as received. Both follow
 * the end while the reader is there and hold still once they scroll up. Under the box, one line
 * names the run's outcome: the status, the Request count, the output and total tokens, the
 * cache-read and cache-write tokens when there are any, and the elapsed time; or an alert says why
 * there is none: a refusal, a stream that ended before `[DONE]`, or a run that did not reach its
 * end (its last `task_begin` never closed).
 *
 * Running again continues the same Session, as a program does with `session_id`; New
 * conversation starts over. Stop asks the Session's abort route, so the stream still ends with
 * `[DONE]`; an approval the Agent's API approval mode asks for — found by the SDK's approval loop
 * — is answered on its `tool_call` row (the kit's Confirmation), and the SDK posts the answer.
 * Leaving the tab mid-run closes the connection, which aborts the run on the server.
 *
 * `ApiTryView` is the card for one state, with no state of its own; the reducer and the driver
 * behind `ApiTryPanel` live in api-try-log.ts.
 */
import { useEffect, useLayoutEffect, useReducer, useRef, type ReactNode } from "react";

import { visibleLines } from "@prismshadow/penguin-core/interfaces";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CopyButton,
  Empty,
  EmptyDescription,
  EmptyHeader,
  LogView,
  LogViewActions,
  LogViewContent,
  LogViewHeader,
  LogViewTitle,
  PromptInput,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  Segmented,
  SegmentedItem,
} from "@prismshadow/penguin-kit";
import { CircleAlertIcon, PlayIcon, SquareIcon } from "lucide-react";
import { useSwapFade } from "@prismshadow/penguin-library-workspace/web/motion";
import {
  ExactInline,
  S,
  TEXT_ONLY_BOX,
  formatBytes,
  refusePastedFiles,
  toastApiError,
  useAgentLocation,
} from "@prismshadow/penguin-web/internal";
import { Tip } from "./kit-parts";
import { TryApproval, TryCaret } from "./api-try-parts";
import {
  approvalDesk,
  initialTryState,
  rawLines,
  reduceTry,
  rowLabel,
  runTry,
  stopTry,
  tryBody,
  unfinished,
} from "./api-try-log";
import type {
  ApprovalDesk,
  TryEventRow,
  TryField,
  TryItemRow,
  TryRow,
  TryState,
  TryView,
} from "./api-try-log";
export interface ApiTryViewProps {
  input: string;
  running: boolean;
  sessionId: string | null;
  /** The rendered view's rows. */
  rows: TryRow[];
  /** The raw view's lines: every payload as received, `[DONE]` last once it came. */
  lines: string[];
  view: TryView;
  result: TryState["result"];
  error: TryState["error"];
  /** The body ended before `[DONE]`. */
  broken: boolean;
  /** Nothing can run (the admin has the Agent API off); `disabledReason` says why. */
  disabled: boolean;
  disabledReason?: string;
  onInput: (text: string) => void;
  onRun: () => void;
  onStop: () => void;
  onNewSession: () => void;
  onView: (view: TryView) => void;
  /** Answers an approval; its buttons stay disabled until the answer settles. */
  onApprove: (toolCallId: string, decision: "allow" | "deny") => Promise<void>;
}

/** One fact of the outcome line: the label muted, the value in the body ink. */
function Stat({
  label,
  children,
  mono = false,
}: {
  label: string;
  children: string;
  mono?: boolean;
}) {
  return (
    <span className="whitespace-nowrap">
      <span className="text-muted-foreground">{label}</span>{" "}
      <span className={`font-medium text-foreground tabular-nums ${mono ? "font-mono" : ""}`}>
        {children}
      </span>
    </span>
  );
}

/**
 * The rendered view's scroller. While the reader is at the end it stays there as the content
 * grows — rows arriving, a row filling in, text re-wrapping once a font lands — and a reader who
 * scrolled up to read is left where they are. Each switch to this view opens at its top.
 */
function RenderedBody({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  /** Where the box last scrolled itself: only a reader going above it leaves the end. */
  const placed = useRef(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (el !== null) atEnd.current = el.scrollHeight <= el.clientHeight;
  }, []);
  useEffect(() => {
    const el = box.current;
    const inner = content.current;
    if (el === null || inner === null || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (!atEnd.current) return;
      el.scrollTop = el.scrollHeight;
      placed.current = el.scrollTop;
    });
    observer.observe(inner);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={box}
      data-testid="api-try-output"
      onScroll={(e) => {
        const el = e.currentTarget;
        // The box's own scroll can land after more rows came in, short of the new end: that is
        // not the reader leaving it. Going back up is.
        if (el.scrollHeight - el.scrollTop - el.clientHeight < 16) atEnd.current = true;
        else if (el.scrollTop < placed.current - 1) atEnd.current = false;
      }}
      className="max-h-128 min-h-0 overflow-auto"
    >
      <div ref={content}>{children}</div>
    </div>
  );
}

/** A tool call's arguments, indented when they parse; as received while they do not yet. */
function prettyArguments(text: string): string {
  if (text.trim() === "") return "";
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

/**
 * Name/value pairs as one run of text: the names muted, the values in the body ink. Inline, so a
 * long value (a list of tool names, an error message) carries on after the short ones and wraps.
 */
function fieldLine(fields: readonly TryField[], after?: ReactNode) {
  return (
    <p className="font-mono text-xs leading-5 break-words">
      {fields.map((field, i) => (
        <span key={i} className="me-3">
          {field.name !== undefined && <span className="text-muted-foreground">{field.name} </span>}
          <span className={field.quiet === true ? "text-muted-foreground" : "text-foreground"}>
            {field.value}
          </span>
        </span>
      ))}
      {after}
    </p>
  );
}

/** A merged message's content: prose in the text face, arguments and output in mono. */
function itemContent(row: TryItemRow, live: boolean, onApprove: ApiTryViewProps["onApprove"]) {
  const caret = live && row.open ? <TryCaret /> : null;
  const tags =
    row.tags.length > 0 ? (
      <span className="me-2 font-mono text-xs text-muted-foreground">{row.tags.join(" ")}</span>
    ) : null;
  switch (row.label) {
    case "text":
    case "thinking":
      return (
        <p
          className={`text-sm leading-relaxed break-words whitespace-pre-wrap ${
            row.label === "text" ? "text-foreground" : "text-muted-foreground"
          }`}
        >
          {tags}
          {row.text}
          {caret}
        </p>
      );
    case "tool_call": {
      const args = prettyArguments(row.text);
      const approval = row.approval;
      return (
        <div className="flex min-w-0 flex-col gap-2 font-mono text-xs leading-5">
          <p className="break-words">
            {tags}
            <span className="font-medium text-foreground">{row.name}</span>
            {args === "" && caret}
          </p>
          {args !== "" && (
            <div className="text-muted-foreground">
              {/* What the buttons below decide on: every character of it is there to see. */}
              <ExactInline lines={visibleLines(args)} />
              {caret}
            </div>
          )}
          {approval?.pending === true && (
            <TryApproval
              asked={approval.toolCallId}
              labels={{ title: S.agent.apiTryApproval, allow: S.chat.approve, deny: S.chat.deny }}
              onDecide={(decision) => onApprove(approval.toolCallId, decision)}
            />
          )}
        </div>
      );
    }
    case "tool_call_output":
      return (
        <div className="font-mono text-xs leading-5">
          {(tags !== null || row.images !== undefined) && (
            <p>
              {tags}
              {row.images !== undefined && (
                <span className="text-muted-foreground">
                  images <span className="text-foreground">{row.images}</span>
                </span>
              )}
            </p>
          )}
          {/* The output's closing newline would read as an empty line. */}
          <pre className="break-words whitespace-pre-wrap">
            {row.text.replace(/\n+$/, "")}
            {caret}
          </pre>
        </div>
      );
    default:
      // Inline media and image inputs: what they are and how big, never the bytes.
      return fieldLine(
        [
          ...row.tags.map((tag) => ({ value: tag, quiet: true })),
          ...(row.media !== undefined
            ? [{ value: row.media.mime }, { value: formatBytes(row.media.bytes) }]
            : [{ value: row.text }]),
        ],
        caret,
      );
  }
}

/** A standalone record's content: its key fields. */
function eventContent(row: TryEventRow) {
  return fieldLine(row.fields);
}

/**
 * The rendered view: one numbered row per message or record, its type as a mono badge before the
 * content (a child Session's rows marked ↳, the Session named on hover).
 */
function renderedRows(p: ApiTryViewProps) {
  return (
    <ol className="flex flex-col gap-2 p-3">
      {p.rows.map((row, i) => (
        <li
          key={row.id}
          data-testid="api-try-row"
          className="grid grid-cols-[3ch_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1 sm:grid-cols-[3ch_auto_minmax(0,1fr)]"
        >
          <span
            aria-hidden
            className="text-end font-mono text-xs leading-5 text-muted-foreground tabular-nums select-none"
          >
            {i + 1}
          </span>
          <Tip label={row.origin}>
            <Badge variant="outline" className="justify-self-start font-mono">
              {row.origin !== undefined && "↳ "}
              {rowLabel(row)}
            </Badge>
          </Tip>
          <div className="col-start-2 min-w-0 sm:col-start-auto">
            {row.kind === "item" ? itemContent(row, p.running, p.onApprove) : eventContent(row)}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Where Run's disabled reason is said to a screen reader. One Try it is on a page at a time. */
const TRY_REASON_ID = "api-try-run-reason";

/** The card as it reads for one state of a run: no state of its own. */
export function ApiTryView(p: ApiTryViewProps) {
  const canRun = !p.disabled && !p.running && p.input.trim() !== "";
  const run = p.result?.run;
  const shown = p.view === "rendered" ? p.rows.length : p.lines.length;
  const notice =
    p.error !== null
      ? `${p.error.status} ${p.error.code} — ${p.error.message}`
      : p.broken
        ? S.agent.apiTryStreamBroken
        : run !== undefined && unfinished(run)
          ? S.agent.apiTryUnfinished
          : null;
  const reason = p.disabled ? p.disabledReason : undefined;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{S.agent.apiTry}</CardTitle>
        <CardDescription>{S.agent.apiTryHint}</CardDescription>
        {p.sessionId !== null && (
          <CardAction>
            <Button size="sm" variant="outline" disabled={p.running} onClick={p.onNewSession}>
              {S.agent.apiTryNewSession}
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <PromptInput
          {...TEXT_ONLY_BOX}
          onSubmit={() => {
            if (canRun) p.onRun();
          }}
        >
          <PromptInputTextarea
            aria-label={S.agent.apiTry}
            value={p.input}
            placeholder={p.sessionId !== null ? S.agent.apiTryFollowUp : S.agent.apiTryExample}
            disabled={p.disabled || p.running}
            onChange={(e) => p.onInput(e.target.value)}
            onPaste={refusePastedFiles}
          />
          <PromptInputFooter>
            <PromptInputTools />
            <Tip
              label={p.running ? S.agent.apiTryStop : (reason ?? S.agent.apiTryRun)}
              wrap={!canRun && !p.running}
            >
              <PromptInputSubmit
                status={p.running ? "streaming" : "ready"}
                onStop={p.onStop}
                disabled={!canRun}
                aria-label={p.running ? S.agent.apiTryStop : S.agent.apiTryRun}
                {...(reason !== undefined ? { "aria-describedby": TRY_REASON_ID } : {})}
              >
                <RunGlyph running={p.running} />
              </PromptInputSubmit>
            </Tip>
            {reason !== undefined && (
              // The tooltip says it on hover; this says it to a screen reader.
              <span id={TRY_REASON_ID} className="sr-only">
                {reason}
              </span>
            )}
          </PromptInputFooter>
        </PromptInput>

        <LogView className="rounded-lg border">
          {/* The Session on the left, the views on the right. A narrow box cuts the id short;
              it is whole in its copy button and in the raw view's hello. */}
          <LogViewHeader className="gap-2">
            {p.sessionId !== null ? (
              // The id and its own copy button, side by side: the header's other copy is the output's.
              <span className="flex min-w-0 items-center gap-1">
                <LogViewTitle className="font-mono" title={p.sessionId}>
                  <span className="text-muted-foreground">session_id </span>
                  {p.sessionId}
                </LogViewTitle>
                <Tip label={S.agent.apiCopy("session_id")}>
                  <CopyButton
                    value={p.sessionId}
                    size="icon-xs"
                    className="shrink-0"
                    aria-label={S.agent.apiCopy("session_id")}
                  />
                </Tip>
              </span>
            ) : (
              <LogViewTitle>{S.agent.apiTryOutput}</LogViewTitle>
            )}
            <LogViewActions className="gap-1">
              {p.lines.length > 0 && (
                <CopyButton value={p.lines.join("\n")} size="xs" variant="ghost">
                  {S.agent.apiTryCopyRaw}
                </CopyButton>
              )}
              <Segmented
                size="sm"
                aria-label={S.agent.apiTryOutput}
                value={p.view}
                onValueChange={(value) => p.onView(value === "raw" ? "raw" : "rendered")}
              >
                <SegmentedItem value="rendered">{S.agent.apiTryRendered}</SegmentedItem>
                <SegmentedItem value="raw">{S.agent.apiTryRaw}</SegmentedItem>
              </Segmented>
            </LogViewActions>
          </LogViewHeader>
          {shown > 0 ? (
            p.view === "rendered" ? (
              <RenderedBody>{renderedRows(p)}</RenderedBody>
            ) : (
              <LogViewContent
                lines={p.lines}
                lineNumbers
                className="max-h-128"
                aria-label={S.agent.apiTryRaw}
              />
            )
          ) : p.running ? (
            // The request is out; nothing has come back yet.
            <p className="px-4 py-3 text-sm">
              <TryCaret />
            </p>
          ) : (
            <Empty className="py-8">
              <EmptyHeader>
                <EmptyDescription>{S.agent.apiTryEmpty}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </LogView>

        {/* The outcome: what the run's records come to, or why the stream gave none. */}
        {notice !== null ? (
          <Alert variant="destructive">
            <CircleAlertIcon aria-hidden />
            <AlertDescription className="font-mono">{notice}</AlertDescription>
          </Alert>
        ) : (
          run !== undefined && (
            // One line that wraps on a narrow card rather than cutting a figure short.
            <p data-testid="api-try-outcome" className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
              <Stat label={S.agent.apiTryStatus} mono>
                {run.status}
              </Stat>
              <Stat label={S.agent.apiTryRequests}>{String(run.requests)}</Stat>
              <Stat label={S.agent.apiTryTokens}>{`${run.usage.output} / ${run.usage.total}`}</Stat>
              {run.usage.cache_read > 0 && (
                <Stat label={S.agent.apiTryCacheRead}>{String(run.usage.cache_read)}</Stat>
              )}
              {run.usage.cache_write > 0 && (
                <Stat label={S.agent.apiTryCacheWrite}>{String(run.usage.cache_write)}</Stat>
              )}
              {p.result !== null && p.result.elapsedMs !== null && (
                <Stat
                  label={S.agent.apiTryElapsed}
                >{`${(p.result.elapsedMs / 1000).toFixed(1)} s`}</Stat>
              )}
            </p>
          )
        )}
      </CardContent>
    </Card>
  );
}

/** The section with its run: the state, the connection to close on leaving, the handlers. */
export function ApiTryPanel({
  projectId,
  agentId,
  disabledReason,
}: {
  projectId: string;
  agentId: string;
  /** Set when nothing can run, saying why (the admin has the Agent API off). */
  disabledReason?: string;
}) {
  const [state, dispatch] = useReducer(reduceTry, S.agent.apiTryExample, initialTryState);
  /** The machine the Agent lives on: the run, its Session and its answers go there. */
  const machineId = useAgentLocation();
  const connection = useRef<AbortController | null>(null);
  /** The current run's open questions: a button's answer goes back to the SDK through it. */
  const desk = useRef<ApprovalDesk | null>(null);
  // Leaving mid-run closes the connection, and the server aborts the run.
  useEffect(() => () => connection.current?.abort(), []);
  const disabled = disabledReason !== undefined;

  return (
    <ApiTryView
      input={state.input}
      running={state.running}
      sessionId={state.sessionId}
      rows={state.rows}
      lines={rawLines(state)}
      view={state.view}
      result={state.result}
      error={state.error}
      broken={state.broken}
      disabled={disabled}
      disabledReason={disabledReason}
      onInput={(text) => dispatch({ type: "input", text })}
      onRun={() => {
        if (state.running || disabled || state.input.trim() === "") return;
        const controller = new AbortController();
        connection.current = controller;
        desk.current = approvalDesk(dispatch);
        void runTry(
          { projectId, agentId, machineId },
          dispatch,
          tryBody(state),
          controller.signal,
          desk.current,
        );
      }}
      onStop={() => {
        stopTry(state, connection.current, machineId).catch((e: unknown) => toastApiError(e));
      }}
      onNewSession={() => dispatch({ type: "reset" })}
      onView={(view) => dispatch({ type: "view", view })}
      onApprove={async (toolCallId, decision) => {
        desk.current?.answer(toolCallId, decision);
      }}
    />
  );
}

/** Run and Stop share one cell: the next glyph fades in where the last one stood. */
function RunGlyph({ running }: { running: boolean }) {
  const box = useRef<HTMLSpanElement>(null);
  useSwapFade(box, running);
  return (
    <span ref={box} aria-hidden className="inline-flex">
      {running ? <SquareIcon className="fill-current" /> : <PlayIcon />}
    </span>
  );
}
