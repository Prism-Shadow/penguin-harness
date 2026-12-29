/**
 * The id a create dialog sends: the one the person typed, or one made from the name. A made id is
 * never the person's to repair: refused by the server, it is left behind and the next one goes out,
 * with a number behind it. Only a typed id is sent as it is, and its refusal is said under it.
 */
import { useState } from "react";
import type { SemanticIdKind } from "@prismshadow/penguin-server/api";
import { ApiError } from "../../api/client";
import { idFromName } from "./id-from-name";

/** The refusals that are about the id sent, by the server's code. */
const ID_REFUSED = new Set([
  "agent_exists",
  "employee_exists",
  "invalid_agent_id",
  "project_exists",
  "invalid_project_id",
  "org_exists",
  "invalid_org_id",
  "channel_exists",
]);
const refusesId = (e: unknown): boolean => e instanceof ApiError && ID_REFUSED.has(e.code);

/** How many made ids one press tries. */
const TRIES = 6;

/** The tail of a neutral id, one for a dialog's life. */
export const fourHex = () =>
  Math.floor(Math.random() * 0x10000)
    .toString(16)
    .padStart(4, "0");

export interface SemanticId {
  /** What Create would send now; empty while there is neither a name nor a typed id. */
  value: string;
  /** Runs `send` with the id; a refused made id is followed by the next, until `run` is left. */
  create: <T>(send: (id: string) => Promise<T>, run: { left: boolean }) => Promise<T>;
  /** Whether a failure is about the id the person typed: the only one said under the id. */
  refusesTyped: (e: unknown) => boolean;
}

export function useSemanticId({
  typed,
  name,
  kind,
  taken,
}: {
  typed: string;
  name: string;
  kind: SemanticIdKind;
  /** Ids the caller knows are taken. */
  taken: readonly string[];
}): SemanticId {
  const [tail] = useState(fourHex);
  const [refused, setRefused] = useState<readonly string[]>([]);
  const own = typed.trim();
  const made = (without: readonly string[]) =>
    name.trim() === "" ? "" : idFromName(name, kind, tail, [...taken, ...without]);
  return {
    value: own !== "" ? own : made(refused),
    create: async (send, run) => {
      if (own !== "") return send(own);
      let without = refused;
      for (let tries = 1; ; tries++) {
        const id = made(without);
        try {
          return await send(id);
        } catch (e) {
          if (!refusesId(e)) throw e;
          without = [...without, id];
          setRefused(without);
          if (tries === TRIES || run.left) throw e;
        }
      }
    },
    refusesTyped: (e) => own !== "" && refusesId(e),
  };
}
