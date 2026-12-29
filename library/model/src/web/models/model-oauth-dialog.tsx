/** Connecting a provider by authorizing in the browser (PKCE). */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { DefaultModelOffer, ModelOAuthErrorCode } from "@prismshadow/penguin-server/api";
import { CircleAlertIcon, ExternalLinkIcon } from "lucide-react";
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
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  Spinner,
  toast,
} from "@prismshadow/penguin-kit";
import * as api from "@prismshadow/penguin-web/internal";
import { S, failureNode, toldNode } from "@prismshadow/penguin-web/internal";
import { type ModelProviderInfo } from "../../model-catalog/index";

/** Where the dialog is: opening a flow, holding one, waiting on an outcome, or reporting a failure. */
/** `done`: the authorization ends in another tab, where a toast here would go unseen. */
type OAuthPhase = "starting" | "ready" | "waiting" | "failed" | "done";

/** How often the redirect flow's outcome is asked for while the user is in the other tab. */
const OAUTH_POLL_MS = 2000;

/**
 * Gets a provider's key by authorizing in the browser. The key and the verifier stay on the server.
 * The way back is the provider's redirect, polled here, or a one-time code by hand where the
 * redirect can't reach this server.
 */
/** The flow's own refusals: the authorization asked again is the way on, nothing failed. */
const OAUTH_REFUSALS: ReadonlySet<ModelOAuthErrorCode> = new Set([
  "invalid_request",
  "code_rejected",
]);

/** A refusal in its own words; a failure with 「[报告问题]」 after them. */
function oauthFlowError(code: ModelOAuthErrorCode | undefined): ReactNode {
  if (code === undefined) return S.models.oauthTimedOut;
  const text = S.models.oauthErrors[code];
  if (OAUTH_REFUSALS.has(code)) return text;
  return toldNode(text, { what: "a model provider's authorization failed", code, detail: null });
}

export function ModelOAuthDialog({
  projectId,
  provider,
  count,
  onClose,
  onApplied,
}: {
  projectId: string;
  provider: ModelProviderInfo;
  /** Models in the group with no key of their own: the ones that will use the new group key. */
  count: number;
  onClose: () => void;
  /** The key landed: how many models use it, and the default model it offers, if any. */
  onApplied: (applied: number, defaultOffer: DefaultModelOffer | undefined) => void;
}) {
  /** The route back the user picked. */
  const [manual, setManual] = useState(false);
  /** The provider doesn't redirect to this address, so the code is the only way back. */
  const [redirectRefused, setRedirectRefused] = useState(false);
  /** Whether the flow in hand takes the code by hand rather than through the redirect. */
  const byHand = manual || redirectRefused;
  const [phase, setPhase] = useState<OAuthPhase>("starting");
  const [flow, setFlow] = useState<{ flowId: string; authorizeUrl: string } | null>(null);
  const [error, setError] = useState<ReactNode>(null);
  const [code, setCode] = useState("");
  /** Submit code pressed with the box empty: said under it until something is typed. */
  const [codeMissing, setCodeMissing] = useState(false);
  const codeId = useId();
  /** How many models use the group key the flow wrote — the sentence the `done` phase reports. */
  const [applied, setApplied] = useState(0);
  /** Bumped to reopen a flow after a failure; switching modes reopens one too (the URL differs). */
  const [attempt, setAttempt] = useState(0);
  // Latest-callback ref: the parent passes an inline arrow, and depending on its identity
  // would tear down and restart the poll interval on every render.
  const onAppliedRef = useRef(onApplied);
  onAppliedRef.current = onApplied;

  // Opened with the dialog: the button's own click can then open the tab, which no popup blocker
  // stops. Back on the screen, the flow in hand goes on.
  const start = useRef<{ asked: string } | null>(null);
  useEffect(() => {
    const asked = JSON.stringify([projectId, provider.id, manual, attempt]);
    if (start.current?.asked === asked) return;
    // Its own mark: a switch to the code and back asks for the same again.
    const mine = { asked };
    start.current = mine;
    setPhase("starting");
    setFlow(null);
    setError(null);
    setCode("");
    void (async () => {
      try {
        const res = await api.startModelOAuth(projectId, {
          provider: provider.id,
          mode: manual ? "manual" : "callback",
        });
        if (start.current !== mine) return;
        if (!manual && res.mode === "manual") setRedirectRefused(true);
        setFlow(res);
        setPhase("ready");
      } catch (e) {
        if (start.current !== mine) return;
        setError(failureNode(e, { what: "a model provider's authorization could not start" }));
        setPhase("failed");
      }
    })();
  }, [projectId, provider.id, manual, attempt]);

  // Redirect mode: the outcome lands on the server, so this tab only learns of it by asking.
  // A flow that has expired answers 404, which reads the same as never coming back.
  useEffect(() => {
    if (phase !== "waiting" || byHand || flow === null) return;
    let stopped = false;
    const tick = async (): Promise<void> => {
      try {
        const res = await api.getModelOAuthStatus(projectId, flow.flowId);
        if (stopped) return;
        if (res.status === "done") {
          // The server's own count, not the table in hand: `rows` is kept through a rejected
          // save so the user can fix and retry, so it can name models the server never wrote.
          const n = res.applied ?? count;
          setApplied(n);
          setPhase("done");
          onAppliedRef.current(n, res.defaultOffer);
          return;
        }
        if (res.status === "error") {
          setError(oauthFlowError(res.error));
          setPhase("failed");
        }
      } catch {
        if (stopped) return;
        setError(S.models.oauthTimedOut);
        setPhase("failed");
      }
    };
    const timer = window.setInterval(() => void tick(), OAUTH_POLL_MS);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [phase, byHand, flow, projectId, count]);

  const openAuthorizePage = (): void => {
    if (flow === null) return;
    window.open(flow.authorizeUrl, "_blank", "noopener,noreferrer");
    if (!byHand) setPhase("waiting");
  };

  const submitCode = async (): Promise<void> => {
    if (flow === null) return;
    if (code.trim() === "") {
      setCodeMissing(true);
      document.getElementById(codeId)?.focus();
      return;
    }
    setPhase("waiting");
    setError(null);
    try {
      const res = await api.submitModelOAuthCode(projectId, flow.flowId, code.trim());
      if (res.ok) {
        const n = res.applied ?? count;
        setApplied(n);
        setPhase("done");
        onAppliedRef.current(n, res.defaultOffer);
        return;
      }
      setError(oauthFlowError(res.error));
      setPhase("failed");
    } catch (e) {
      setError(failureNode(e, { what: "a model provider's authorization code was not taken" }));
      setPhase("failed");
    }
  };

  const primary =
    phase === "failed" ? (
      <Button onClick={() => setAttempt((n) => n + 1)}>{S.models.oauthRetry}</Button>
    ) : byHand ? (
      <Button disabled={flow === null || phase === "waiting"} onClick={() => void submitCode()}>
        {phase === "waiting" && <Spinner />}
        {S.models.oauthSubmitCode}
      </Button>
    ) : (
      <Button disabled={flow === null} onClick={openAuthorizePage}>
        {S.models.oauthAuthorize}
        <ExternalLinkIcon />
      </Button>
    );

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{S.models.oauthTitle(provider.label)}</DialogTitle>
          <DialogDescription>
            {phase === "done"
              ? S.models.oauthAppliedBody(provider.label, applied)
              : S.models.oauthIntro(provider.label, count)}
          </DialogDescription>
        </DialogHeader>
        {phase === "starting" && (
          <p role="status" className="flex items-center gap-2 text-muted-foreground">
            <Spinner />
            {S.models.platformKeyStarting}
          </p>
        )}
        {phase !== "done" && byHand && (
          // The code route: open the page, then paste what it shows.
          <FieldGroup>
            <Button
              variant="outline"
              disabled={flow === null}
              onClick={openAuthorizePage}
              className="self-start"
            >
              {S.models.oauthAuthorize}
              <ExternalLinkIcon />
            </Button>
            <Field data-invalid={codeMissing || undefined}>
              <FieldLabel htmlFor={codeId}>{S.models.oauthCodeLabel}</FieldLabel>
              <Input
                id={codeId}
                required
                value={code}
                aria-invalid={codeMissing || undefined}
                onChange={(e) => {
                  setCode(e.target.value);
                  if (e.target.value.trim() !== "") setCodeMissing(false);
                }}
                className="font-mono"
                autoComplete="off"
              />
              <FieldDescription>{S.models.oauthManualHint}</FieldDescription>
              <FieldError>{codeMissing ? S.models.oauthCodeRequired : null}</FieldError>
            </Field>
          </FieldGroup>
        )}
        {phase === "waiting" && !byHand && (
          <p role="status" className="flex items-center gap-2 text-muted-foreground">
            <Spinner />
            {S.models.oauthWaiting}
          </p>
        )}
        {error !== null && (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {phase !== "done" && !redirectRefused && (
          <Button
            variant="link"
            size="sm"
            onClick={() => setManual((v) => !v)}
            className="self-start"
          >
            {manual ? S.models.oauthCallbackSwitch : S.models.oauthManualSwitch}
          </Button>
        )}
        <DialogFooter>
          {/* Done is an outcome, not a choice: a "cancel" beside it would offer to undo a key
              that is already written. */}
          {phase === "done" ? (
            <Button variant="outline" onClick={onClose}>
              {S.common.close}
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={onClose}>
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
