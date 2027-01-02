/**
 * Where an Agent stands with a remote MCP server's sign-in, in the server's row, and the dialog
 * behind it: the way in, or whose sign-in it is and the way out. Members read; the owner changes.
 * The way in ({@link useSignInFlow}) is also a step of the server's own dialog, after a save.
 *
 * It names the host the owner is asked to approve on before anything opens: the MCP server chose
 * that address, not we. The flow is opened when the step shows, so that the button's own click
 * opens the page and no popup blocker stands in between. The browser then comes back to the
 * server, which is asked until it knows; where it can't come back (another machine, plain HTTP in
 * the local network), the owner pastes the address it ended on.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Button,
  GlyphIcon,
  ICONS,
  ICON_SIZE,
  Input,
  Modal,
  Spinner,
  toastSuccess,
} from "@prismshadow/penguin-ui";
import type {
  McpServerSignIn,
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
  toneInk,
} from "@prismshadow/penguin-web/internal";

const POLL_MS = 2_000;

/** The Agent, and the machine it lives on (null: this server); that machine's server keeps the sign-in. */
interface AgentRef {
  projectId: string | null;
  agentId: string;
  machineId: string | null;
}

/** The Agent's servers that have a sign-in or ask for one, by name; `reload` after an edit or a sign-in. */
export function useMcpSignIns({ projectId, agentId, machineId }: AgentRef) {
  const [servers, setServers] = useState<ReadonlyMap<string, McpServerSignIn>>(new Map());
  const latest = useRef(0);
  const reload = useCallback(() => {
    if (projectId === null || agentId === "") return;
    const reading = ++latest.current;
    api.getMcpSignIns(projectId, agentId, machineId).then(
      (res) => {
        if (latest.current === reading) setServers(new Map(res.servers.map((s) => [s.name, s])));
      },
      // A machine with an older version has no such route: its rows say nothing of a sign-in.
      () => undefined,
    );
  }, [projectId, agentId, machineId]);
  useEffect(() => {
    reload();
    // Back from the browser's approval, the dialog may be closed: nothing else would tell.
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [reload]);
  return { servers, reload };
}

interface McpSignInProps extends AgentRef {
  projectId: string;
  server: McpServerSignIn;
  isOwner: boolean;
  onChanged: () => void;
}

/** The sign-in in the server's row: what is missing in the attention tone with its button, else a quiet way to the account. */
export function McpSignIn(props: McpSignInProps) {
  const { server, isOwner } = props;
  const [open, setOpen] = useState(false);
  const isLacking = server.signedIn && server.missingScopes !== undefined;
  if (!isOwner) {
    const by = server.account?.signedInBy;
    return (
      <span
        data-tooltip={!server.signedIn ? S.mcpAuth.ownerSignsIn : by && S.mcpAuth.signedInAs(by)}
        data-tooltip-content="text"
        className={`text-xs ${server.signedIn ? "text-fg-muted" : toneInk.attention}`}
      >
        {server.signedIn ? S.mcpAuth.signedIn : S.mcpAuth.needsSignIn}
      </span>
    );
  }
  const isQuiet = server.signedIn && !isLacking;
  return (
    <span className="inline-flex items-center gap-2">
      {!server.signedIn && (
        <span
          role="img"
          aria-label={S.mcpAuth.needsSignIn}
          data-tooltip={S.mcpAuth.needsSignIn}
          data-tooltip-content="text"
          className="inline-flex"
        >
          <GlyphIcon d={ICONS.signIn} size={ICON_SIZE.inlineGlyph} className={toneInk.attention} />
        </span>
      )}
      <Button size="sm" variant={isQuiet ? "ghost" : "secondary"} onClick={() => setOpen(true)}>
        {!server.signedIn ? S.mcpAuth.signIn : isLacking ? S.mcpAuth.grantMore : S.mcpAuth.signedIn}
      </Button>
      {open && <McpSignInDialog {...props} onClose={() => setOpen(false)} />}
    </span>
  );
}

function McpSignInDialog(props: McpSignInProps & { onClose: () => void }) {
  const [signingIn, setSigningIn] = useState(!props.server.signedIn);
  return signingIn ? (
    <SignIn {...props} />
  ) : (
    <SignedIn {...props} onGrantMore={() => setSigningIn(true)} />
  );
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

/** The way out, also of a sign-in that has ended: what is left of it goes. */
function useSignOut({
  projectId,
  agentId,
  machineId,
  server,
  onClose,
  onChanged,
}: McpSignInProps & { onClose: () => void }) {
  const [busy, setBusy] = useState(false);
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
  return { busy, signOut };
}

/** Whose sign-in the Agent uses, and the way out. */
function SignedIn(props: McpSignInProps & { onClose: () => void; onGrantMore: () => void }) {
  const { server, onClose, onGrantMore } = props;
  const { busy, signOut } = useSignOut(props);
  const { account, missingScopes } = server;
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
          {missingScopes !== undefined && (
            <Button size="sm" variant="primary" disabled={busy} onClick={onGrantMore}>
              {S.mcpAuth.grantMore}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-fg-muted">{S.mcpAuth.sharedIdentity}</p>
        <dl className="space-y-1.5">
          <Fact label={S.mcpAuth.approvedAt}>{account?.issuerHost}</Fact>
          {account?.signedInBy !== undefined && (
            <Fact label={S.mcpAuth.signedInBy}>{S.mcpAuth.penguinUser(account.signedInBy)}</Fact>
          )}
          {account !== undefined && (
            <Fact label={S.mcpAuth.signedInAt}>{formatDateTime(account.signedInAt)}</Fact>
          )}
          {account !== undefined && account.scopes.length > 0 && (
            <Fact label={S.mcpAuth.access}>{account.scopes.join(", ")}</Fact>
          )}
          {missingScopes !== undefined && (
            <Fact label={S.mcpAuth.accessMissing}>{missingScopes.join(", ")}</Fact>
          )}
        </dl>
      </div>
    </Modal>
  );
}

const ERRORS = () => S.mcpAuth.errors as Record<string, string | undefined>;

/** Why no sign-in could start; the value under it is what the person needs to put it right. */
function startError(cause: unknown): ReactNode {
  const known = cause instanceof ApiError && ERRORS()[cause.code.replace(/^mcp_oauth_/, "")];
  if (!known) return failureNode(cause, { what: "a sign-in to an MCP server could not start" });
  const value = cause.details?.["value"];
  return (
    <>
      {known}
      {typeof value === "string" && (
        <code className="mt-1.5 block font-mono text-fg select-all [overflow-wrap:anywhere]">
          {value}
        </code>
      )}
    </>
  );
}

/** The dialog that signs in, from the server's row. */
function SignIn(props: McpSignInProps & { onClose: () => void }) {
  const { server, onClose, onChanged } = props;
  const { busy, signOut } = useSignOut(props);
  /** As it was when the dialog opened: the outcome changes the row behind it. */
  const [isForMore] = useState(server.signedIn);
  const { body, action, done } = useSignInFlow({
    ...props,
    server: server.name,
    onDone: onChanged,
  });
  return (
    <Modal
      open
      title={isForMore ? S.mcpAuth.grantMore : S.mcpAuth.title(server.name)}
      onClose={onClose}
      footer={
        <>
          <Button size="sm" onClick={onClose}>
            {done ? S.common.close : S.common.cancel}
          </Button>
          {action}
        </>
      }
    >
      {done ? (
        <p className="text-sm">{S.mcpAuth.done(server.name)}</p>
      ) : (
        <div className="space-y-3">
          {!server.signedIn && server.account !== undefined && (
            <p className="flex flex-wrap items-baseline gap-x-3 text-sm">
              {S.mcpAuth.accessEnded}
              <Button size="sm" variant="link" disabled={busy} onClick={() => void signOut()}>
                {S.mcpAuth.signOut}
              </Button>
            </p>
          )}
          {body}
        </div>
      )}
    </Modal>
  );
}

/**
 * One sign-in, for the dialog it is a step of: what the person reads, and the button that goes on.
 * Opened when `server` names one; null waits. `onDone` is called once the Agent is signed in.
 */
export function useSignInFlow({
  projectId,
  agentId,
  machineId,
  server,
  onDone,
}: AgentRef & { projectId: string; server: string | null; onDone: () => void }): {
  body: ReactNode;
  action: ReactNode;
  done: boolean;
} {
  const [flow, setFlow] = useState<McpSignInStartResponse | null>(null);
  const [opened, setOpened] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<ReactNode>(null);
  const [pasting, setPasting] = useState(false);
  const [address, setAddress] = useState("");
  /** The pasted address was not taken; the flow stays open. */
  const [wrongAddress, setWrongAddress] = useState(false);
  const [checking, setChecking] = useState(false);
  /** Bumped to open a new flow after a failure. */
  const [attempt, setAttempt] = useState(0);
  // An inline arrow of the parent would restart the poll at every render.
  const finished = useRef(onDone);
  finished.current = onDone;

  useEffect(() => {
    let cancelled = false;
    setFlow(null);
    setOpened(false);
    setDone(false);
    setError(null);
    setAddress("");
    if (server === null) return;
    api.startMcpSignIn(projectId, agentId, server, machineId).then(
      (started) => {
        if (cancelled) return;
        // Where the browser ends on another origin than this page's, nothing there may answer. A
        // machine's server, reached through this one, is never found there.
        const back = new URL(started.authorizeUrl).searchParams.get("redirect_uri") ?? "";
        setPasting(machineId !== null || !back.startsWith(`${window.location.origin}/`));
        setFlow(started);
      },
      (cause: unknown) => !cancelled && setError(startError(cause)),
    );
    return () => {
      cancelled = true;
    };
  }, [projectId, agentId, machineId, server, attempt]);

  /** Shows how a flow stands; true once it is over. */
  const settle = useCallback((answer: McpSignInFlowResponse): boolean => {
    if (answer.status === "pending") return false;
    if (answer.status === "error") setError(S.mcpAuth.errors[answer.error ?? "refused"]);
    else {
      setDone(true);
      finished.current();
    }
    return true;
  }, []);

  const isWaiting = flow !== null && opened && !done && error === null;
  useEffect(() => {
    if (!isWaiting) return;
    let timer: number | undefined;
    let stopped = false;
    const tick = async (): Promise<void> => {
      try {
        const answer = await api.pollMcpSignIn(projectId, agentId, flow.flowId, machineId);
        if (stopped || settle(answer)) return;
      } catch (cause) {
        if (stopped) return;
        // Only a flow that is gone ends the wait; a connection that failed is asked again.
        if (cause instanceof ApiError && cause.status === 404) {
          setError(S.mcpAuth.expired);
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
  }, [isWaiting, flow, projectId, agentId, machineId, settle]);

  const openPage = () => {
    window.open(flow!.authorizeUrl, "_blank", "noopener,noreferrer");
    setOpened(true);
  };
  const submitAddress = async () => {
    setChecking(true);
    try {
      settle(await api.pasteMcpSignIn(projectId, agentId, flow!.flowId, address, machineId));
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === "mcp_oauth_wrong_address") {
        setWrongAddress(true);
      } else if (cause instanceof ApiError && cause.status === 404) setError(S.mcpAuth.expired);
      else toastApiError(cause);
    } finally {
      setChecking(false);
    }
  };

  const action = done ? null : error !== null ? (
    <Button size="sm" variant="primary" onClick={() => setAttempt((n) => n + 1)}>
      {S.mcpAuth.retry}
    </Button>
  ) : isWaiting && pasting ? (
    <Button
      size="sm"
      variant="primary"
      disabled={checking || address.trim() === ""}
      onClick={() => void submitAddress()}
    >
      {S.mcpAuth.finish}
    </Button>
  ) : (
    <Button size="sm" variant="primary" disabled={flow === null} onClick={openPage}>
      {opened ? S.mcpAuth.openPageAgain : S.mcpAuth.signIn}
    </Button>
  );

  const body = (
    <>
      <p className="text-sm text-fg-muted">{S.mcpAuth.sharedIdentity}</p>
      {error !== null && <div className="text-xs text-red-600 dark:text-red-400">{error}</div>}
      {error === null && flow === null && (
        <p className="flex items-center gap-1.5 text-xs text-fg-muted">
          <Spinner size="xs" label={S.common.loading} />
          {S.mcpAuth.starting}
        </p>
      )}
      {error === null && flow !== null && (
        <dl className="space-y-1.5">
          <Fact label={S.mcpAuth.approveAt}>
            <span className="font-medium">{flow.authorizationHost}</span>
            {flow.chosenByServer && (
              <span className="block text-xs text-fg-muted">{S.mcpAuth.chosenByServer}</span>
            )}
          </Fact>
          <Fact label={S.mcpAuth.forServer}>{flow.serverHost}</Fact>
          {flow.scopes.length > 0 && <Fact label={S.mcpAuth.access}>{flow.scopes.join(", ")}</Fact>}
        </dl>
      )}
      {isWaiting && pasting && (
        <>
          <Input
            size="sm"
            label={S.mcpAuth.addressLabel}
            hint={S.mcpAuth.addressHint}
            error={wrongAddress ? S.mcpAuth.wrongAddress : undefined}
            value={address}
            onChange={(e) => {
              setAddress(e.target.value);
              setWrongAddress(false);
            }}
            className="font-mono"
            autoComplete="off"
          />
          <Button size="sm" variant="link" onClick={openPage}>
            {S.mcpAuth.openPageAgain}
          </Button>
        </>
      )}
      {isWaiting && !pasting && (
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
    </>
  );
  return { body, action, done };
}
