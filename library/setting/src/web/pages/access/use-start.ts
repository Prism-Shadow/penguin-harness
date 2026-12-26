/**
 * What new conversations start with on one machine, as the server tells every signed-in person
 * (`GET /api/projects/:id/chat-defaults`): read again when the sandbox's settings or the Project's
 * own defaults are saved on this page or over it.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  apiErrorText,
  getChatDefaults,
  onPluginConfigSaved,
  useProjectIfAny,
} from "@prismshadow/penguin-web/internal";
import type { ChatDefaultsDto } from "@prismshadow/penguin-server/api";

/** Sent by the Project's settings once its defaults are saved (chat-defaults-event.ts). */
const PROJECT_DEFAULTS_SAVED = "penguin:chat-defaults-changed";

export type StartRead =
  /** The person has no Project. */
  | { state: "none" }
  | { state: "reading" }
  | { state: "failed"; reason: string }
  | { state: "ready"; defaults: ChatDefaultsDto };

/** No Project to ask about: the list of them is still read, can't be read, or is empty. */
function withoutProject(list: ReturnType<typeof useProjectIfAny>): StartRead {
  const failure = list?.projectsFailure ?? null;
  if (failure !== null) return { state: "failed", reason: apiErrorText(failure.cause) };
  return { state: list?.projectsLoading === true ? "reading" : "none" };
}

export function useStart(machine: string | null): {
  read: StartRead;
  project: { id: string; name: string } | null;
  reload: () => Promise<void>;
} {
  const list = useProjectIfAny();
  const current = list?.currentProject ?? null;
  const projectId = current?.projectId ?? null;
  const [read, setRead] = useState<StartRead>({ state: "reading" });
  const turn = useRef(0);

  const ask = useCallback(async () => {
    const mine = ++turn.current;
    if (projectId === null) return;
    let next: StartRead;
    try {
      next = { state: "ready", defaults: await getChatDefaults(projectId, machine) };
    } catch (e) {
      next = { state: "failed", reason: apiErrorText(e) };
    }
    // An answer a later question has overtaken is dropped.
    if (mine === turn.current) setRead(next);
  }, [projectId, machine]);

  useEffect(() => {
    setRead({ state: "reading" });
    void ask();
    const again = () => void ask();
    const unsubscribe = onPluginConfigSaved("sandbox", again);
    window.addEventListener(PROJECT_DEFAULTS_SAVED, again);
    return () => {
      turn.current++;
      unsubscribe();
      window.removeEventListener(PROJECT_DEFAULTS_SAVED, again);
    };
  }, [ask]);

  const reloadProjects = list?.reloadProjects;
  const reload = useCallback(async () => {
    // A failure here is said again by the list itself, which also reads itself anew.
    if (projectId === null) await reloadProjects?.().catch(() => undefined);
    else await ask();
  }, [projectId, reloadProjects, ask]);

  return {
    read: projectId === null ? withoutProject(list) : read,
    project: projectId === null ? null : { id: projectId, name: current?.name ?? projectId },
    reload,
  };
}
