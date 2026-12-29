import { useEffect, useInsertionEffect, useRef, useState, type ReactNode } from "react";
import type { DefaultModelOffer } from "@prismshadow/penguin-server/api";
import type {
  PlatformAuthFlowErrorCode,
  PlatformAuthFlowStatusResponse,
  PlatformAuthStartResponse,
} from "@prismshadow/penguin-library-model/platform-auth-flow";
import {
  type KeyAuthEndpoints,
  ApiError,
  isElectronRenderer,
  S,
  failureNode,
  toldNode,
} from "@prismshadow/penguin-web/internal";
import {
  Alert,
  AlertDescription,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Spinner,
} from "@prismshadow/penguin-kit";
import { CircleAlertIcon } from "lucide-react";

const POLL_MS = 3_000;

type Phase = "starting" | "ready" | "waiting" | "applying" | "failed" | "done";

/** The flow's own refusals: the authorization asked again is the way on, nothing failed. */
const FLOW_REFUSALS: ReadonlySet<PlatformAuthFlowErrorCode> = new Set([
  "invalid_key",
  "expired",
  "locked",
  "already_delivered",
]);

/** The words that name the vendor; the rest is the same for all. */
export interface KeyAuthTexts {
  intro: (count: number) => string;
  appliedBody: (applied: number) => string;
  errors: Record<PlatformAuthFlowErrorCode, string>;
}

/**
 * Signing in where the server fetches the key: start, then poll, on the endpoints given (Penguin
 * Go's relay, ModelScope's bridge). It reports how many models use the key and the default model it
 * offers.
 */
export function KeyAuthDialog({
  projectId,
  providerLabel,
  count,
  endpoints,
  texts,
  onClose,
  onApplied,
}: {
  projectId: string;
  providerLabel: string;
  count: number;
  endpoints: KeyAuthEndpoints;
  texts: KeyAuthTexts;
  onClose: () => void;
  onApplied: (applied: number, defaultOffer: DefaultModelOffer | undefined) => void;
}) {
  // A browser needs the tab opened inside the click, before the URL is known, or its popup blocker
  // stops it. The desktop window refuses a blank one and opens the URL once it is known.
  const bridge = !isElectronRenderer(navigator.userAgent);
  const [phase, setPhase] = useState<Phase>("ready");
  const [flow, setFlow] = useState<PlatformAuthStartResponse | null>(null);
  const [error, setError] = useState<ReactNode>(null);
  const [applied, setApplied] = useState(0);
  const [retrySeconds, setRetrySeconds] = useState(0);
  const [retryableApply, setRetryableApply] = useState(false);
  const completedRef = useRef(false);
  const startGenerationRef = useRef(0);
  const onAppliedRef = useRef(onApplied);
  onAppliedRef.current = onApplied;
  // The poll effect below must not depend on these two: a caller building its `texts` inline
  // would hand this component a new object every render, and the effect would restart the poll
  // on each one.
  const endpointsRef = useRef(endpoints);
  endpointsRef.current = endpoints;
  const textsRef = useRef(texts);
  textsRef.current = texts;

  /** A flow that ended in an error: a refusal in its words alone, a failure with 「[报告问题]」. */
  const flowError = (code: PlatformAuthFlowErrorCode | undefined): ReactNode => {
    const text =
      (code !== undefined ? textsRef.current.errors[code] : undefined) ??
      textsRef.current.errors.upstream_failed;
    if (code !== undefined && FLOW_REFUSALS.has(code)) return text;
    return toldNode(text, {
      what: "a provider key authorization failed",
      ...(code !== undefined ? { code } : {}),
      detail: null,
    });
  };

  // An insertion effect ends as the dialog is closed. The others also end as its page is left, and
  // the start under way goes on through that.
  useInsertionEffect(
    () => () => {
      startGenerationRef.current += 1;
    },
    [],
  );

  useEffect(() => {
    if (retrySeconds <= 0) return;
    const timer = window.setTimeout(
      () => setRetrySeconds((seconds) => Math.max(0, seconds - 1)),
      1_000,
    );
    return () => window.clearTimeout(timer);
  }, [retrySeconds]);

  useEffect(() => {
    if ((phase !== "waiting" && phase !== "applying") || flow === null) return;
    let stopped = false;
    let timer: number | undefined;
    const { current: auth } = endpointsRef;
    const tick = async (): Promise<void> => {
      try {
        const next = await auth.status(projectId, flow.flowId);
        if (stopped) return;
        if (next.status === "pending") {
          timer = window.setTimeout(() => void tick(), POLL_MS);
          return;
        }
        if (next.status === "applying") {
          setPhase("applying");
          timer = window.setTimeout(() => void tick(), POLL_MS);
          return;
        }
        if (next.status === "completed") {
          const nextApplied = next.applied ?? count;
          setApplied(nextApplied);
          setPhase("done");
          if (!completedRef.current) {
            completedRef.current = true;
            onAppliedRef.current(nextApplied, next.defaultOffer);
          }
          return;
        }
        const canRetryApply = next.status === "apply_failed";
        setError(flowError(next.error));
        setRetryableApply(canRetryApply);
        if (!canRetryApply) setFlow(null);
        setPhase("failed");
      } catch (cause) {
        if (stopped) return;
        setError(failureNode(cause, { what: "a provider key authorization could not be read" }));
        setRetryableApply(false);
        if (cause instanceof ApiError && cause.code === auth.flowNotFoundCode) {
          setFlow(null);
        }
        setPhase("failed");
      }
    };
    void tick();
    return () => {
      stopped = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [count, flow, phase, projectId]);

  const close = (): void => {
    startGenerationRef.current += 1;
    if (flow !== null && phase !== "done") {
      void endpoints.cancel(projectId, flow.flowId).catch(() => {});
    }
    onClose();
  };

  const beginAuthorization = async (): Promise<void> => {
    if (phase === "starting" || retrySeconds > 0) return;
    if (flow !== null) {
      void endpoints.cancel(projectId, flow.flowId).catch(() => {});
    }
    completedRef.current = false;
    setFlow(null);
    setError(null);
    setRetryableApply(false);
    setPhase("starting");
    const generation = ++startGenerationRef.current;

    // Open synchronously from the click so browsers do not treat the eventual navigation as
    // an unsolicited popup while the server creates the one-time authorization request.
    const authorizationTab = bridge ? window.open("about:blank", "_blank") : null;
    if (authorizationTab !== null) authorizationTab.opener = null;
    try {
      const started = await endpoints.start(projectId);
      if (generation !== startGenerationRef.current) {
        authorizationTab?.close();
        void endpoints.cancel(projectId, started.flowId).catch(() => {});
        return;
      }
      setFlow(started);
      if (!bridge) {
        window.open(started.authorizeUrl, "_blank", "noopener,noreferrer");
        setPhase("waiting");
        return;
      }
      if (authorizationTab === null) {
        // Popup blockers can still intervene. Keep the created request and let the next
        // explicit click open its URL without consuming another platform start quota.
        setPhase("ready");
        return;
      }
      authorizationTab.location.replace(started.authorizeUrl);
      setPhase("waiting");
    } catch (cause) {
      authorizationTab?.close();
      if (generation !== startGenerationRef.current) return;
      setError(failureNode(cause, { what: "a provider key authorization could not start" }));
      if (cause instanceof ApiError && cause.retryAfterSeconds !== undefined) {
        setRetrySeconds(cause.retryAfterSeconds);
      }
      setPhase("failed");
    }
  };

  const retryApply = async (): Promise<void> => {
    if (flow === null) return;
    setError(null);
    setPhase("applying");
    try {
      const next: PlatformAuthFlowStatusResponse = await endpoints.retryApply(
        projectId,
        flow.flowId,
      );
      if (next.status !== "completed") {
        setError(flowError(next.error));
        setRetryableApply(next.status === "apply_failed");
        setPhase("failed");
        return;
      }
      const nextApplied = next.applied ?? count;
      setApplied(nextApplied);
      setPhase("done");
      if (!completedRef.current) {
        completedRef.current = true;
        onAppliedRef.current(nextApplied, next.defaultOffer);
      }
    } catch (cause) {
      const code = cause instanceof ApiError ? cause.code : undefined;
      // It is saved already, or being saved: an earlier try got through and its answer was lost.
      // Asking for the state tells which.
      if (code?.endsWith("_auth_not_retryable")) {
        setPhase("waiting");
        return;
      }
      setError(failureNode(cause, { what: "a provider key could not be saved" }));
      const gone = code === endpoints.flowNotFoundCode;
      if (gone) setFlow(null);
      setRetryableApply(!gone);
      setPhase("failed");
    }
  };

  const primary =
    phase === "failed" && retryableApply ? (
      <Button onClick={() => void retryApply()}>{S.models.oauthSaveAgain}</Button>
    ) : (
      <Button
        disabled={
          // While it waits the button opens the same page again: its tab may have been closed.
          phase === "starting" || phase === "applying" || retrySeconds > 0
        }
        onClick={() => {
          if (flow !== null) {
            window.open(flow.authorizeUrl, "_blank", "noopener,noreferrer");
            setPhase("waiting");
            return;
          }
          void beginAuthorization();
        }}
      >
        {phase === "failed"
          ? retrySeconds > 0
            ? `${S.models.oauthRetry} (${retrySeconds}s)`
            : S.models.oauthRetry
          : S.models.oauthAuthorize}
      </Button>
    );

  const working = phase === "starting" || phase === "waiting" || phase === "applying";
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{S.models.oauthTitle(providerLabel)}</DialogTitle>
          <DialogDescription>
            {phase === "done" ? texts.appliedBody(applied) : texts.intro(count)}
          </DialogDescription>
        </DialogHeader>
        {working && (
          <p className="flex items-center gap-2 text-muted-foreground">
            <Spinner />
            {phase === "starting"
              ? S.models.platformKeyStarting
              : phase === "applying"
                ? S.models.platformKeyApplying
                : S.models.oauthWaiting}
          </p>
        )}
        {error !== null && (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          {phase === "done" ? (
            <Button variant="outline" onClick={close}>
              {S.common.close}
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={close}>
                {S.common.cancel}
              </Button>
              {primary}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
