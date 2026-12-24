/**
 * QQ scan-to-connect — the alternative to copying an App ID and an App Secret out of the QQ
 * developer console by hand: a QR code, scanned in the QQ app, that hands the credentials
 * straight to the server.
 *
 * What this component may and may not know is the whole design. The server registers a bind
 * task under an AES key it keeps, and this component receives a task handle, a URL, and a
 * status. It never sees the key, and it never sees the App Secret — a completed poll returns
 * the App ID and the saved binding, because the credentials went into storage server-side
 * without passing back through the browser. That is the same rule that keeps a stored secret
 * from round-tripping through the form above it.
 *
 * The QR is rendered from the URL locally rather than fetched as an image: the URL is short,
 * a generated `<svg>` stays crisp at any size, and an image request would put the task handle
 * into a third party's logs.
 *
 * Dark-on-white in both themes, deliberately. A QR inverted for a dark background is read
 * unreliably by phone cameras that assume dark modules on a light field, and a scan that
 * silently fails on half the machines is worse than a white plate in a dark panel.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import type {
  MessagingBindingInfo,
  QQBindingInfo,
  QQScanPollResponse,
} from "@prismshadow/penguin-library-messaging/vocabulary";
import {
  Button,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  FieldDescription,
  QRCode,
} from "@prismshadow/penguin-kit";
import { QrCodeIcon } from "lucide-react";
// The app's toasts still render through the UI package's toaster (p4.md).
import { toastError, toastSuccess } from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import { apiErrorText, S, toastApiError } from "@prismshadow/penguin-web/internal";

/**
 * One QR code, generated here from the URL and inlined as SVG (the kit's QRCode): no image
 * request can carry the task handle anywhere, and it is dark-on-white with its quiet zone in
 * both themes. Exported for tests and for the WeChat panel.
 */
export function QrCode({ value, label }: { value: string; label: string }) {
  return <QRCode value={value} aria-label={label} className="size-44" />;
}

/**
 * Consecutive poll failures ridden out before the code comes down. The interval fires
 * whether or not the previous request came back, so a single 502 from a busy platform must
 * not take the QR off the screen while the user is still walking to their phone — their
 * scan would then bind nothing and they would never learn why.
 */
const POLL_FAILURES_TOLERATED = 3;

/** How many lapsed codes are replaced automatically before the panel stops asking for another. */
const AUTO_REFRESH_LIMIT = 3;

/** One poll attempt's outcome, as the loop hands it to the classifier. */
export type QQScanAttempt = { ok: true; res: QQScanPollResponse } | { ok: false; error: unknown };

/** What the loop has seen so far, NOT counting the attempt being classified. */
export interface QQScanTally {
  /** Consecutive attempts that failed; any attempt that came back resets it. */
  failures: number;
  /** Codes already replaced automatically after the platform reported one expired. */
  refreshes: number;
}

/** What one attempt tells the panel to do next. */
export type QQScanStep =
  | { kind: "wait" }
  | { kind: "refresh" }
  | { kind: "bound"; appId: string; binding: QQBindingInfo | undefined }
  | {
      kind: "stop";
      notice: string;
      /**
       * The task is still the server's to forget: true when the panel gave up on a task
       * nothing has resolved, false when the platform already reported it expired and the
       * server consumed it on that poll.
       */
      releaseTask: boolean;
      /**
       * The failed poll's error, kept beside its words so the toast offers its report; absent
       * when the platform's own answer ended the scan.
       */
      error?: unknown;
    };

/**
 * Classifies one poll attempt — the `updateCheckOutcome` idiom: the decision is a pure
 * function, and the loop around it only carries the tally and performs the effects.
 *
 * Two of the four answers are why this is a function at all. A failed attempt is `wait`
 * until it has failed several times running, so a transient error does not abandon a scan
 * mid-flight. And `refresh` is capped: a platform answering `expired` to tasks it has just
 * created — clock skew, throttling, an outage returning one fixed code — would otherwise
 * loop create/poll for as long as the panel stays open, two requests every couple of
 * seconds, against both this server and QQ.
 */
export function qqScanStep(attempt: QQScanAttempt, tally: QQScanTally): QQScanStep {
  if (!attempt.ok) {
    return tally.failures + 1 < POLL_FAILURES_TOLERATED
      ? { kind: "wait" }
      : {
          kind: "stop",
          notice: S.qq.scanFailed(apiErrorText(attempt.error)),
          releaseTask: true,
          error: attempt.error,
        };
  }
  const { res } = attempt;
  if (res.status === "completed") {
    return { kind: "bound", appId: res.appId ?? "", binding: res.binding };
  }
  if (res.status !== "expired") return { kind: "wait" };
  return tally.refreshes + 1 > AUTO_REFRESH_LIMIT
    ? { kind: "stop", notice: S.qq.scanExpiredRepeatedly, releaseTask: false }
    : { kind: "refresh" };
}

/** Where the flow stands, as the panel shows it. */
type ScanPhase =
  | { kind: "idle" }
  | { kind: "starting" }
  | { kind: "waiting"; taskId: string; qrUrl: string; pollMs: number; refreshed: boolean };

export function QQScanConnect({
  sessionId,
  /** The channel's connection is enabled: a scan would rebind a live connector, so it is gated. */
  enabled,
  /** Nothing is stored yet: the scan is the step at hand, so its button is the main one. */
  first,
  /** Fired when a scan stored a binding, so the editor refreshes its facts and baseline. */
  onBound,
}: {
  sessionId: string;
  enabled: boolean;
  first: boolean;
  onBound: (binding: MessagingBindingInfo) => void;
}) {
  const [phase, setPhase] = useState<ScanPhase>({ kind: "idle" });
  /** The task the effects act on, read by the unmount cleanup without re-running it. */
  const taskRef = useRef<string | null>(null);
  /** Set once the component is going away, so an in-flight poll stops writing state. */
  const goneRef = useRef(false);
  /** What `qqScanStep` classifies each attempt against; lives outside React state, like taskRef. */
  const tallyRef = useRef<QQScanTally>({ failures: 0, refreshes: 0 });

  const start = useCallback(
    async (refreshed: boolean) => {
      setPhase({ kind: "starting" });
      // A new task starts a fresh failure count; only a scan the USER asked for starts a
      // fresh refresh count, or the cap on automatic replacement would never be reached.
      tallyRef.current = { failures: 0, refreshes: refreshed ? tallyRef.current.refreshes : 0 };
      try {
        const res = await api.startQQScan(sessionId);
        if (goneRef.current) {
          // Started into a component that is already gone: drop the task rather than leave
          // the server holding a key nobody will ever poll for.
          void api.cancelQQScan(sessionId, res.taskId).catch(() => {});
          return;
        }
        taskRef.current = res.taskId;
        setPhase({
          kind: "waiting",
          taskId: res.taskId,
          qrUrl: res.qrUrl,
          pollMs: res.pollMs,
          refreshed,
        });
      } catch (e) {
        if (goneRef.current) return;
        taskRef.current = null;
        setPhase({ kind: "idle" });
        toastApiError(e, { text: S.qq.scanFailed(apiErrorText(e)) });
      }
    },
    [sessionId],
  );

  const stop = useCallback(() => {
    const taskId = taskRef.current;
    taskRef.current = null;
    setPhase({ kind: "idle" });
    if (taskId !== null) void api.cancelQQScan(sessionId, taskId).catch(() => {});
  }, [sessionId]);

  // The poll loop. Restarted whenever the task changes and torn down with it; what each
  // answer means is `qqScanStep`'s, so this only carries the tally and does the effects —
  // an expired code is replaced rather than stranding the user in front of a dead one, and
  // giving up releases the task instead of leaving the server holding its key.
  useEffect(() => {
    if (phase.kind !== "waiting") return;
    const { taskId, pollMs } = phase;
    let cancelled = false;
    const timer = setInterval(() => {
      void (async () => {
        if (cancelled) return;
        let attempt: QQScanAttempt;
        try {
          attempt = { ok: true, res: await api.pollQQScan(sessionId, taskId) };
        } catch (error) {
          attempt = { ok: false, error };
        }
        if (cancelled) return;
        const step = qqScanStep(attempt, tallyRef.current);
        tallyRef.current = {
          failures: attempt.ok ? 0 : tallyRef.current.failures + 1,
          refreshes: tallyRef.current.refreshes,
        };
        if (step.kind === "wait") return;
        taskRef.current = null;
        if (step.kind === "refresh") {
          tallyRef.current = { failures: 0, refreshes: tallyRef.current.refreshes + 1 };
          void start(true);
          return;
        }
        setPhase({ kind: "idle" });
        if (step.kind === "bound") {
          toastSuccess(S.qq.scanDone(step.appId));
          if (step.binding !== undefined) onBound(step.binding);
          return;
        }
        // A run of failed polls says nothing about the server, so the task may well still be
        // live: it is released here the way cancel and unmount release one, rather than left
        // holding its key until the sweep.
        if (step.releaseTask) void api.cancelQQScan(sessionId, taskId).catch(() => {});
        if ("error" in step) toastApiError(step.error, { text: step.notice });
        else toastError(step.notice);
      })();
    }, pollMs);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
    // `start` and `onBound` are stable enough for this to key on the task alone; re-running
    // on their identity would restart the poll on every render of the host.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase.kind === "waiting" ? phase.taskId : null, sessionId]);

  // Leaving the editor drops the task: the server then forgets its key immediately instead
  // of holding it until the TTL sweep.
  useEffect(() => {
    goneRef.current = false;
    return () => {
      goneRef.current = true;
      const taskId = taskRef.current;
      taskRef.current = null;
      if (taskId !== null) void api.cancelQQScan(sessionId, taskId).catch(() => {});
    };
  }, [sessionId]);

  if (phase.kind !== "waiting") {
    // Just the control. What scanning is and what it spares the user is semantics — read
    // once, then in the way forever — so it is disclosed in the setup fold rather than
    // standing beside the button: a control is not a title for a sentence.
    return (
      <ScanStartButton
        disabled={phase.kind === "starting" || enabled}
        reason={enabled ? S.qq.scanDisableFirst : null}
        main={first}
        onClick={() => void start(false)}
      >
        {phase.kind === "starting" ? S.qq.scanStarting : S.qq.scanStart}
      </ScanStartButton>
    );
  }

  return (
    <ScanCard
      qrUrl={phase.qrUrl}
      qrLabel={S.qq.scanQrLabel}
      title={S.qq.scanWaiting}
      description={S.qq.scanSteps}
      refreshed={phase.refreshed ? S.qq.scanRefreshed : null}
      privacy={S.qq.scanPrivacy}
      onCancel={stop}
    />
  );
}

/**
 * A scan in progress, as a Card: what to do (title and steps), Cancel at its action, the code,
 * and what to know about it. Shared with the WeChat panel, which puts its verification step in
 * `children`.
 */
export function ScanCard({
  qrUrl,
  qrLabel,
  title,
  description,
  refreshed,
  privacy,
  onCancel,
  children,
}: {
  qrUrl: string;
  qrLabel: string;
  title: string;
  description?: string | undefined;
  /** Said only once a code has actually lapsed: a standing note that codes expire is noise. */
  refreshed: string | null;
  privacy: string;
  onCancel: () => void;
  children?: ReactNode;
}) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description !== undefined && <CardDescription>{description}</CardDescription>}
        <CardAction>
          <Button size="sm" variant="ghost" onClick={onCancel}>
            {S.common.cancel}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-3">
        <QrCode value={qrUrl} label={qrLabel} />
        {children}
        {refreshed !== null && <p className="text-sm text-muted-foreground">{refreshed}</p>}
        <p className="text-xs text-muted-foreground">{privacy}</p>
      </CardContent>
    </Card>
  );
}

/**
 * The scan's start button. While the connection is enabled it is off, and the line under it
 * says what makes it available (the disabled-and-read-only pattern), as its description too.
 * Shared with the WeChat panel.
 */
export function ScanStartButton({
  disabled,
  reason,
  main,
  onClick,
  children,
}: {
  disabled: boolean;
  /** Why it is off, when that is something the reader can change; null otherwise. */
  reason: string | null;
  /** The panel's main action: a first connection, with nothing stored to replace. */
  main: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  const reasonId = useId();
  return (
    <div className="flex flex-col items-start gap-2">
      <Button
        variant={main ? "default" : "outline"}
        disabled={disabled}
        {...(reason !== null ? { "aria-describedby": reasonId } : {})}
        onClick={onClick}
      >
        <QrCodeIcon />
        {children}
      </Button>
      {reason !== null && <FieldDescription id={reasonId}>{reason}</FieldDescription>}
    </div>
  );
}
