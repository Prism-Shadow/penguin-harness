/**
 * Signing an Agent in to one MCP server, and what it is signed in as (mcp-sign-in-status.tsx opens
 * it from the server's row; owners only).
 *
 * The way in names the host the owner is asked to approve on before anything opens: the MCP server
 * chose that address, not we. The flow is opened when the dialog shows, so that the button's own
 * click opens the page and no popup blocker stands in between. The browser then comes back to the
 * server, which this dialog asks until it knows; where it can't come back (another machine, plain
 * HTTP in the local network), the owner pastes the address it ended on.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Input, Modal, Spinner, toastSuccess } from "@prismshadow/penguin-ui";
import type {
  McpServerSignIn,
  McpSignInErrorCode,
  McpSignInFlowResponse,
  McpSignInStartResponse,
} from "@prismshadow/penguin-library-mcp/types";
import * as api from "@prismshadow/penguin-web/internal";
import {
  ApiError,
  S,
  failureNode,
  formatDateTime,
  toastApiError,
  toldNode,
} from "@prismshadow/penguin-web/internal";

const POLL_MS = 2_000;

type Phase = "starting" | "ready" | "waiting" | "failed" | "done";

/** Outcomes that a person's choice or a new try settles: said plainly, with nothing to report. */
const REFUSALS: ReadonlySet<McpSignInErrorCode> = new Set([
  "denied",
  "entry_changed",
  "client_id_needed",
  "issuer_needed",
  "https_needed",
  "not_supported",
  "no_pkce",
]);

function isErrorCode(code: string): code is McpSignInErrorCode {
  return Object.hasOwn(S.mcpAuth.errors, code);
}

function errorNode(code: McpSignInErrorCode): ReactNode {
  const text = S.mcpAuth.errors[code];
  if (REFUSALS.has(code)) return text;
  return toldNode(text, { what: "a sign-in to an MCP server failed", code, detail: null });
}

function startError(cause: unknown): ReactNode {
  const code = cause instanceof ApiError ? cause.code.replace(/^mcp_oauth_/, "") : "";
  const issuer = cause instanceof ApiError ? cause.details?.["issuer"] : undefined;
  if (code === "issuer_needed" && issuer !== undefined) {
    return (
      <>
        {errorNode(code)}
        <code className="mt-1.5 block font-mono text-fg select-all [overflow-wrap:anywhere]">
          issuer: {issuer}
        </code>
      </>
    );
  }
  if (isErrorCode(code)) return errorNode(code);
  return failureNode(cause, { what: "a sign-in to an MCP server could not start" });
}

/** One fact of the sign-in: its name, and the value as it is. */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap gap-x-3 text-sm">
      <dt className="w-28 shrink-0 text-fg-muted">{label}</dt>
      <dd className="min-w-0 flex-1 basis-40 [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

export interface McpSignInDialogProps {
  projectId: string;
  agentId: string;
  /** The machine the Agent lives on (null: this server); its server keeps the credential. */
  machineId: string | null;
  server: McpServerSignIn;
  /** Reached by calls, not through the tool list: a sign-in serves running conversations too. */
  onDemand: boolean;
  onClose: () => void;
  /** Signed in or out: the list is to be read again. */
  onChanged: () => void;
}

export function McpSignInDialog(props: McpSignInDialogProps) {
  const { server } = props;
  const [signingIn, setSigningIn] = useState(
    server.account === undefined || server.state === "sign_in_again",
  );
  return signingIn ? (
    <SignInFlow {...props} />
  ) : (
    <SignedIn {...props} onSignIn={() => setSigningIn(true)} />
  );
}

/** What the Agent is signed in as, with the ways to change it. */
function SignedIn({
  projectId,
  agentId,
  machineId,
  server,
  onClose,
  onChanged,
  onSignIn,
}: McpSignInDialogProps & { onSignIn: () => void }) {
  const [busy, setBusy] = useState(false);
  const { account, wantedScopes = [] } = server;
  const signOut = async () => {
    setBusy(true);
    try {
      await api.signOutOfMcpServer(projectId, agentId, server.name, machineId);
      toastSuccess(S.mcpAuth.signedOut(server.name));
      onChanged();
      onClose();
    } catch (e) {
      toastApiError(e);
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      title={S.mcpAuth.accountTitle(server.name)}
      onClose={onClose}
      footer={
        <>
          <Button size="sm" disabled={busy} onClick={() => void signOut()}>
            {S.mcpAuth.signOut}
          </Button>
          <Button
            size="sm"
            variant={wantedScopes.length > 0 ? "primary" : "secondary"}
            disabled={busy}
            onClick={onSignIn}
          >
            {wantedScopes.length > 0 ? S.mcpAuth.grantMore : S.mcpAuth.signInAgain}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-fg-muted">{S.mcpAuth.sharedIdentity}</p>
        <dl className="space-y-1.5">
          <Fact label={S.mcpAuth.approvedAt}>{account?.issuerHost}</Fact>
          {account?.signedInBy !== undefined && (
            <Fact label={S.mcpAuth.signedInBy}>
              {S.mcpAuth.penguinUser(account.signedInBy)}
              <span className="block text-xs text-fg-muted">{S.mcpAuth.accountUnknown}</span>
            </Fact>
          )}
          {account !== undefined && (
            <Fact label={S.mcpAuth.signedInAt}>{formatDateTime(account.signedInAt)}</Fact>
          )}
          {account !== undefined && account.scopes.length > 0 && (
            <Fact label={S.mcpAuth.access}>{account.scopes.join(", ")}</Fact>
          )}
          {wantedScopes.length > 0 && (
            <Fact label={S.mcpAuth.accessMissing}>{wantedScopes.join(", ")}</Fact>
          )}
        </dl>
      </div>
    </Modal>
  );
}

function SignInFlow({
  projectId,
  agentId,
  machineId,
  server,
  onDemand,
  onClose,
  onChanged,
}: McpSignInDialogProps) {
  const [phase, setPhase] = useState<Phase>("starting");
  const [flow, setFlow] = useState<McpSignInStartResponse | null>(null);
  const [error, setError] = useState<ReactNode>(null);
  /** The owner says that the browser did not come back. */
  const [pasting, setPasting] = useState(false);
  const [address, setAddress] = useState("");
  /** Why the pasted address was not taken; the flow stays open. */
  const [addressError, setAddressError] = useState<string | undefined>(undefined);
  const [checking, setChecking] = useState(false);
  /** Bumped to open a new flow after a failure. */
  const [attempt, setAttempt] = useState(0);
  // Latest-callback ref: an inline arrow of the parent would restart the poll at every render.
  const changed = useRef(onChanged);
  changed.current = onChanged;

  useEffect(() => {
    let cancelled = false;
    setPhase("starting");
    setFlow(null);
    setError(null);
    setAddress("");
    setAddressError(undefined);
    // A machine's server is reached through this one, so no browser can be sent back to it.
    const mode = machineId === null ? "callback" : "manual";
    api.startMcpSignIn(projectId, agentId, server.name, { mode }, machineId).then(
      (started) => {
        if (cancelled) return;
        setFlow(started);
        setPhase("ready");
      },
      (cause: unknown) => {
        if (cancelled) return;
        setError(startError(cause));
        setPhase("failed");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [projectId, agentId, machineId, server.name, attempt]);

  /** Shows how a flow stands; true once it is over. */
  const settle = useCallback((answer: McpSignInFlowResponse): boolean => {
    if (answer.status === "pending") return false;
    if (answer.status === "done") {
      setPhase("done");
      changed.current();
    } else {
      setError(errorNode(answer.error ?? "refused"));
      setPhase("failed");
    }
    return true;
  }, []);

  useEffect(() => {
    if (phase !== "waiting" || flow === null || flow.mode === "manual") return;
    let stopped = false;
    let timer: number | undefined;
    const tick = async (): Promise<void> => {
      try {
        const answer = await api.pollMcpSignIn(projectId, agentId, flow.flowId, machineId);
        if (stopped || settle(answer)) return;
      } catch (cause) {
        if (stopped) return;
        // Only a flow that is gone ends the wait; a connection that failed is asked again.
        if (cause instanceof ApiError && cause.status === 404) {
          setError(S.mcpAuth.expired);
          setPhase("failed");
          return;
        }
      }
      timer = window.setTimeout(() => void tick(), POLL_MS);
    };
    timer = window.setTimeout(() => void tick(), POLL_MS);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [phase, flow, projectId, agentId, machineId, settle]);

  const openPage = () => {
    if (flow === null) return;
    window.open(flow.authorizeUrl, "_blank", "noopener,noreferrer");
    setPhase("waiting");
  };

  const submitAddress = async () => {
    if (flow === null || address.trim() === "") return;
    setChecking(true);
    setAddressError(undefined);
    try {
      settle(
        await api.pasteMcpSignIn(projectId, agentId, flow.flowId, { url: address }, machineId),
      );
    } catch (cause) {
      const code = cause instanceof ApiError ? cause.code : "";
      if (code === "mcp_oauth_wrong_address") setAddressError(S.mcpAuth.wrongAddress);
      else if (code === "mcp_oauth_flow_not_found" || code === "mcp_oauth_flow_used") {
        setError(S.mcpAuth.expired);
        setPhase("failed");
      } else toastApiError(cause);
    } finally {
      setChecking(false);
    }
  };

  const byHand = flow?.mode === "manual" || pasting;
  const open = phase === "ready" || phase === "waiting";
  const more = server.state === "connected" && (server.wantedScopes?.length ?? 0) > 0;
  const title = more ? S.mcpAuth.grantMoreTitle(server.name) : S.mcpAuth.title(server.name);

  const primary =
    phase === "failed" ? (
      <Button size="sm" variant="primary" onClick={() => setAttempt((n) => n + 1)}>
        {S.mcpAuth.retry}
      </Button>
    ) : byHand && phase === "waiting" ? (
      <Button
        size="sm"
        variant="primary"
        disabled={checking || address.trim() === ""}
        onClick={() => void submitAddress()}
      >
        {S.mcpAuth.finish}
      </Button>
    ) : (
      <Button size="sm" variant="primary" disabled={!open} onClick={openPage}>
        {phase === "waiting" ? S.mcpAuth.openPageAgain : S.mcpAuth.openPage}
      </Button>
    );

  return (
    <Modal
      open
      title={title}
      onClose={onClose}
      footer={
        phase === "done" ? (
          <Button size="sm" onClick={onClose}>
            {S.common.close}
          </Button>
        ) : (
          <>
            <Button size="sm" onClick={onClose}>
              {S.common.cancel}
            </Button>
            {primary}
          </>
        )
      }
    >
      <div className="space-y-3">
        {phase === "done" ? (
          <p className="text-sm">
            {onDemand ? S.mcpAuth.doneOnDemand(server.name) : S.mcpAuth.done(server.name)}
          </p>
        ) : (
          <>
            {server.state === "sign_in_again" && <p className="text-sm">{S.mcpAuth.accessEnded}</p>}
            <p className="text-sm text-fg-muted">{S.mcpAuth.sharedIdentity}</p>
          </>
        )}
        {phase === "starting" && (
          <p className="flex items-center gap-1.5 text-xs text-fg-muted">
            <Spinner size="xs" label={S.common.loading} />
            {S.mcpAuth.starting}
          </p>
        )}
        {flow !== null && open && (
          <dl className="space-y-1.5">
            <Fact label={S.mcpAuth.approveAt}>
              <span className="font-medium">{flow.authorizationHost}</span>
              {flow.authorizationHost !== flow.serverHost && (
                <span className="block text-xs text-fg-muted">{S.mcpAuth.chosenByServer}</span>
              )}
            </Fact>
            <Fact label={S.mcpAuth.forServer}>{flow.serverHost}</Fact>
            {flow.scopes.length > 0 && (
              <Fact label={S.mcpAuth.access}>{flow.scopes.join(", ")}</Fact>
            )}
          </dl>
        )}
        {phase === "waiting" && byHand && (
          <>
            <Input
              size="sm"
              label={S.mcpAuth.addressLabel}
              hint={S.mcpAuth.addressHint}
              error={addressError}
              value={address}
              onChange={(e) => {
                setAddress(e.target.value);
                setAddressError(undefined);
              }}
              className="font-mono"
              autoComplete="off"
            />
            <Button size="sm" variant="link" onClick={openPage}>
              {S.mcpAuth.openPageAgain}
            </Button>
          </>
        )}
        {phase === "waiting" && !byHand && (
          <>
            <p className="flex items-center gap-1.5 text-xs text-fg-muted">
              <Spinner size="xs" label={S.common.loading} />
              {S.mcpAuth.waiting}
            </p>
            <Button variant="link" size="sm" onClick={() => setPasting(true)}>
              {S.mcpAuth.pasteInstead}
            </Button>
          </>
        )}
        {error !== null && phase === "failed" && (
          <div className="text-xs text-red-600 dark:text-red-400">{error}</div>
        )}
      </div>
    </Modal>
  );
}
