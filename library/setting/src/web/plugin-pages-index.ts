/**
 * What the plugin pages are made from: this server's plugin library and, for an admin, its plugin
 * settings. Null until both have answered, so a page's name never changes under the reader; a read
 * that fails counts as empty. Each connected machine's settings join as it answers and hold nothing
 * back.
 *
 * The plugin market follows this server's library anyway and hands it over (`market`): it is not
 * read a second time, and the settings are asked for again as what the servers hold changes.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PluginConfigEntry, PluginItem } from "@prismshadow/penguin-library-plugin/types";
import * as api from "@prismshadow/penguin-web/internal";

export interface PluginPagesIndex {
  library: PluginItem[];
  entries: PluginConfigEntry[];
  /** The machines that have answered, in the Project's order, each with its settings groups. */
  machines: Array<{ machine: string; entries: PluginConfigEntry[] }>;
  /** Whether a machine has not answered yet: a plugin that only it has may still come. */
  waiting: boolean;
  /** Why this server's plugin settings could not be read, in words. */
  failed?: string;
  /** Asks this server again; resolves once what it answered is here. */
  retry: () => Promise<void>;
}

/** What the plugin market knows already. */
export interface MarketHoldings {
  /** This server's plugins, one array for one answer; null until they are read. */
  library: PluginItem[] | null;
  /** The plugins and running modules of every server, as one string: a new one asks again. */
  held: string;
}

const NO_MACHINES: readonly string[] = [];
const NO_PLUGINS: PluginItem[] = [];

export function usePluginPagesIndex(
  open: boolean,
  isAdmin: boolean,
  machineIds: readonly string[] = NO_MACHINES,
  market?: MarketHoldings,
): PluginPagesIndex | null {
  const readsLibrary = market === undefined;
  const known = market === undefined ? undefined : (market.library ?? NO_PLUGINS);
  const held = market?.held;
  const [local, setLocal] = useState<Omit<
    PluginPagesIndex,
    "machines" | "waiting" | "retry"
  > | null>(null);
  const [answers, setAnswers] = useState<ReadonlyMap<string, PluginConfigEntry[]>>(new Map());
  const localSnapRef = useRef<{ isAdmin: boolean; sig: string } | null>(null);
  const reading = useRef(0);
  /** Asks this server; an answer that a later question has overtaken is dropped. */
  const retry = useCallback(async () => {
    const turn = ++reading.current;
    const [library, read] = await Promise.all([
      readsLibrary
        ? api.getPluginLibrary(null).then(
            (r) => r.groups.flatMap((g) => g.plugins),
            () => [],
          )
        : [],
      isAdmin
        ? api.adminGetPluginConfig(null).then(
            (r) => ({ entries: r.plugins }),
            (e: unknown) => ({ entries: [], failed: api.apiErrorText(e) }),
          )
        : { entries: [] },
    ]);
    if (turn !== reading.current) return;
    const sig = JSON.stringify([library, read]);
    if (localSnapRef.current?.isAdmin === isAdmin && localSnapRef.current.sig === sig) return;
    localSnapRef.current = { isAdmin, sig };
    setLocal({ library, ...read });
  }, [isAdmin, readsLibrary]);
  useEffect(() => {
    if (!open) return;
    if (localSnapRef.current !== null && localSnapRef.current.isAdmin !== isAdmin) {
      localSnapRef.current = null;
      setLocal((prev) => (prev === null ? prev : null));
      setAnswers((prev) => (prev.size === 0 ? prev : new Map()));
    }
    void retry();
    return () => {
      reading.current++;
    };
  }, [open, isAdmin, retry, held]);

  // A new array with the same machines is the same question.
  const machinesKey = machineIds.join("\0");
  const localKnown = local !== null;
  useEffect(() => {
    if (!open || !isAdmin || !localKnown || machinesKey === "") return;
    let cancelled = false;
    for (const machine of machinesKey.split("\0")) {
      void api.adminGetPluginConfig(machine).then(
        (r) => {
          if (!cancelled) setAnswers((prev) => new Map(prev).set(machine, r.plugins));
        },
        () => {
          // A machine that cannot answer adds no page; its groups stay out of reach until
          // Settings opens again. What it answered before stays.
          if (!cancelled) setAnswers((prev) => new Map(prev).set(machine, prev.get(machine) ?? []));
        },
      );
    }
    return () => {
      cancelled = true;
    };
  }, [open, isAdmin, localKnown, machinesKey, held]);

  return useMemo(() => {
    if (local === null) return null;
    const ids = machinesKey === "" ? NO_MACHINES : machinesKey.split("\0");
    const machines = ids.flatMap((machine) => {
      const entries = answers.get(machine);
      return entries === undefined ? [] : [{ machine, entries }];
    });
    const waiting = isAdmin && machines.length < ids.length;
    return { ...local, ...(known !== undefined && { library: known }), machines, waiting, retry };
  }, [local, known, machinesKey, answers, isAdmin, retry]);
}
