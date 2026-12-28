/**
 * Where an Agent's remote MCP servers stand with their sign-ins, as the servers table shows it: one
 * cell per server that says it and, for the Project owner, opens the dialog that changes it
 * (mcp-sign-in-dialog.tsx). Members read the state and whose sign-in it is.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@prismshadow/penguin-ui";
import type { McpServerSignIn } from "@prismshadow/penguin-library-mcp/types";
import * as api from "@prismshadow/penguin-web/internal";
import { S, toneInk } from "@prismshadow/penguin-web/internal";
import { McpSignInDialog } from "./mcp-sign-in-dialog";

export interface McpSignIns {
  of(name: string): McpServerSignIn | undefined;
  /** Reads the states again, after an edit or a sign-in; asks the servers nothing is known about. */
  reload(): void;
}

/**
 * The states of an Agent's servers: what the server knows at once, then again after it has asked
 * the ones nothing is known about, which can take as long as the slowest of them.
 */
export function useMcpSignIns(
  projectId: string | null,
  agentId: string,
  machineId: string | null,
): McpSignIns {
  const [states, setStates] = useState<ReadonlyMap<string, McpServerSignIn>>(new Map());
  const latest = useRef(0);
  const reload = useCallback(() => {
    if (projectId === null || agentId === "") return;
    const reading = ++latest.current;
    const read = (check: boolean) =>
      api.getMcpSignIns(projectId, agentId, check, machineId).then(({ servers }) => {
        if (latest.current === reading) setStates(new Map(servers.map((s) => [s.name, s])));
      });
    // A server of an older version has no such route: the table then shows no states.
    read(false)
      .then(() => read(true))
      .catch(() => undefined);
  }, [projectId, agentId, machineId]);
  useEffect(() => {
    reload();
    return () => {
      latest.current += 1;
    };
  }, [reload]);
  return { of: (name) => states.get(name), reload };
}

/** Whether a server's row has anything to say about a sign-in. */
export function hasSignInState(server: McpServerSignIn | undefined): boolean {
  return server !== undefined && server.state !== "not_needed" && server.state !== "unchecked";
}

export function McpSignInCell({
  projectId,
  agentId,
  machineId,
  isOwner,
  server,
  onDemand,
  onChanged,
}: {
  projectId: string;
  agentId: string;
  machineId: string | null;
  isOwner: boolean;
  server: McpServerSignIn;
  /** Reached by calls, not through the tool list: a sign-in serves running conversations too. */
  onDemand: boolean;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  if (!hasSignInState(server)) return null;
  const more = server.state === "connected" && (server.wantedScopes?.length ?? 0) > 0;

  // Without a credential there is nothing to change until the server answers.
  if (server.state === "unreachable" && (!isOwner || server.account === undefined)) {
    return (
      <span
        data-tooltip={S.mcpAuth.unreachableHint}
        data-tooltip-content="text"
        className={`text-xs whitespace-nowrap ${toneInk.attention}`}
      >
        {S.mcpAuth.unreachable}
      </span>
    );
  }
  if (!isOwner) {
    const by = server.account?.signedInBy;
    return (
      <span
        data-tooltip={
          server.state !== "connected"
            ? S.mcpAuth.ownerSignsIn
            : by !== undefined
              ? S.mcpAuth.signedInAs(by)
              : undefined
        }
        data-tooltip-content="text"
        className={`text-xs whitespace-nowrap ${server.state === "connected" ? "text-fg-muted" : toneInk.attention}`}
      >
        {server.state === "connected" ? S.mcpAuth.signedIn : S.mcpAuth.needsSignIn}
      </span>
    );
  }
  const label = {
    connected: more ? S.mcpAuth.grantMoreShort : S.mcpAuth.signedIn,
    sign_in: S.mcpAuth.signIn,
    sign_in_again: S.mcpAuth.signInAgain,
    unreachable: S.mcpAuth.unreachable,
    not_needed: "",
    unchecked: "",
  }[server.state];
  return (
    <>
      <Button
        size="sm"
        variant={
          (server.state === "connected" && !more) || server.state === "unreachable"
            ? "ghost"
            : "secondary"
        }
        onClick={() => setOpen(true)}
      >
        {label}
      </Button>
      {open && (
        <McpSignInDialog
          projectId={projectId}
          agentId={agentId}
          machineId={machineId}
          server={server}
          onDemand={onDemand}
          onClose={() => setOpen(false)}
          onChanged={onChanged}
        />
      )}
    </>
  );
}
