/**
 * Machines: the fleet as a kit `ItemGroup` of machine rows (machine-card.tsx), as the kit's
 * Section and Item pages list machines; a row opens the Machine sheet.
 *
 * A row's actions: Use starts a new conversation in the machine's temporary workspace, Settings
 * opens the Machine sheet, and More actions holds Sync config (a connected machine on this
 * server's build) and Delete, which takes the machine off this Project after a confirmation that
 * says plainly what happens: the connection drops, and the program and its data stay on the
 * machine, its host in the ssh config. The Machine sheet holds every other verb
 * (machine-detail-dialog.tsx). While the server brings a machine back, or after it stopped trying,
 * the row's footer and the sheet show the retry status, with its Retry.
 *
 * One row per machine, this server first, then the machines in use by name. A row says the state
 * once, as a kit `Status` beside the name. While machines in use carry another build, an alert
 * under the title counts them and updates them all at once, after a confirmation. What lasts until
 * someone fixes this server — no build to push, a failed checkout build — is a warning banner
 * across the top of the page.
 *
 * Add machine, the page's one primary action at the end of the title row (and the empty list's
 * action), opens the add dialog (add-machine-dialog.tsx): a host from the ssh config, or a new one
 * by hand. A machine added there has a row at once — enabling, it shows its progress; added only,
 * its sheet offers Enable — and keeps it, a failed first install included, until it is deleted.
 *
 * The list is the one live account of the machines (state/machines.tsx): the server says when
 * it changed and the page reads it again, so a job's steps advance as they happen. While a job is
 * on its way the page also reads it every few seconds, in case a word from the server was lost.
 * The servers are re-probed on a widening schedule (probe-schedule.ts) so a machine that went
 * quiet is noticed without a tap.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import type {
  MachineInfo,
  MachinesResponse,
  MachinesUseResponse,
  SshHostResponse,
} from "@prismshadow/penguin-library-machine/contract";
import {
  Alert,
  AlertAction,
  AlertBanner,
  AlertDescription,
  AlertTitle,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Checkbox,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  Item,
  ItemActions,
  ItemContent,
  ItemGroup,
  ItemMedia,
  PageFrame,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderTitle,
  MotionItem,
  MotionList,
  Skeleton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import {
  CircleAlertIcon,
  PlusIcon,
  RefreshCwIcon,
  ServerIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import { toastSuccess } from "@prismshadow/penguin-ui";
import {
  api,
  useProject,
  useLocale,
  useMachines,
  S,
  useDocumentTitle,
  toastApiError,
  failureNode,
  ReadFailed,
  toldNode,
} from "@prismshadow/penguin-web/internal";
import {
  anyJobPending,
  imageNotice,
  jobFor,
  localMachine,
  machinesInUse,
  updateNotice,
} from "./machines-view";
import { probeDelayMs, probeFingerprint } from "./probe-schedule";
import { SshHostDialog } from "./ssh-host-dialog";
import { AddMachineDialog, type AddedMachines } from "./add-machine-dialog";

import { MachineCard } from "./machine-card";
import { MachineDetailDialog, type MachineVerb } from "./machine-detail-dialog";

import { programDirOf } from "./machine-detail-view";
import {
  type DialogPresenceProps,
  DialogPresence,
} from "@prismshadow/penguin-library-workspace/web/dialog-presence";

/** While a job is on its way, the page reads the list this often too: a net under the server's word. */
const FALLBACK_POLL_MS = 5_000;

const MONO = "font-mono text-xs tabular-nums";

/**
 * A verb that stops or removes something, waiting on its confirmation: deleting a machine from
 * the Project, stopping its server, uninstalling the program, reinstalling it (the server there
 * restarts), and updating every machine that is behind (each reinstalls and reconnects).
 */
type PendingVerb =
  | { kind: "delete"; id: string }
  | { kind: "stop"; id: string }
  | { kind: "uninstall"; id: string }
  | { kind: "reinstall"; id: string }
  | { kind: "updateAll"; ids: string[] };

export function MachinesPage() {
  useDocumentTitle(S.machines.pageTitle);
  const { locale } = useLocale();
  const navigate = useNavigate();
  // Machines belong to the Project, like every other row in this nav group: switching
  // Projects switches which machines are listed, and enabling one here gives the machine to
  // THIS Project — the same one whose Model credentials it will be handed.
  const { currentProject } = useProject();
  const projectId = currentProject?.projectId ?? null;
  const account = useMachines();
  const state = account.state;
  const { accept, refresh } = account;
  /** What the last request from this page answered with when it failed; the list's own read error otherwise. */
  const [error, setError] = useState<ReactNode>(null);
  const shownError = error ?? account.error;
  /** True while a POST has not come back yet. */
  const [posting, setPosting] = useState(false);
  /** The host whose ssh form is open, to configure it; null while closed. */
  const [hostForm, setHostForm] = useState<SshHostResponse | null>(null);
  /** The add dialog is open. */
  const [adding, setAdding] = useState(false);
  /** Moves when that form saves, so an open Machine dialog reads the host block again. */
  const [hostEpoch, setHostEpoch] = useState(0);
  const [pendingVerb, setPendingVerb] = useState<PendingVerb | null>(null);
  /** The uninstall confirmation's box: the data directory goes too. Off each time it opens. */
  const [removeData, setRemoveData] = useState(false);
  /** The machine whose dialog is open, by id; null while none is. */
  const [openId, setOpenId] = useState<string | null>(null);
  /** What the update notice was waved away at (machines-view.ts `updateNotice`). */
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());

  // While a job is on its way the server tells the page of every step; a word lost on the way
  // (a stream reconnecting) is caught by reading the list every few seconds meanwhile.
  const pending = state !== null && anyJobPending(state);
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => void refresh(), FALLBACK_POLL_MS);
    return () => clearInterval(timer);
  }, [pending, refresh]);

  const machines = useMemo(() => state?.machines ?? [], [state]);
  const inUse = useMemo(() => (state === null ? [] : machinesInUse(state)), [state]);
  const local = useMemo(() => (state === null ? null : localMachine(state)), [state]);
  const jobs = useMemo(() => state?.jobs ?? [], [state]);
  const imageVersion = state?.imageVersion ?? null;
  const notice = useMemo(
    () => (state === null ? null : updateNotice(state, dismissed)),
    [state, dismissed],
  );
  /** The open dialog's machine: one with a card on this page, or none. */
  const openMachine = useMemo(
    () =>
      openId === null
        ? null
        : ([...(local === null ? [] : [local]), ...inUse].find((m) => m.id === openId) ?? null),
    [openId, local, inUse],
  );
  // A machine that left the list (deleted) takes its dialog with it, and does not reopen it
  // should it come back later.
  useEffect(() => {
    if (openId !== null && state !== null && openMachine === null) setOpenId(null);
  }, [openId, state, openMachine]);

  /**
   * Re-probe the servers in use on a widening schedule. Separate from the server's own word on
   * the list: that one follows jobs and connections, this one watches the servers nobody is
   * touching and has to stay cheap for hours.
   */
  const settledRounds = useRef(0);
  const lastPrint = useRef<string | null>(null);
  const probe = useCallback(async () => {
    if (projectId === null) return;
    try {
      const next = await api.probeMachines(projectId);
      const print = probeFingerprint(next.machines);
      // A round that changed nothing widens the interval; anything moving resets it.
      settledRounds.current = print === lastPrint.current ? settledRounds.current + 1 : 0;
      lastPrint.current = print;
      accept(next);
      setError(null);
    } catch (err) {
      setError(
        failureNode(err, { what: "the machines could not be probed", mask: { hosts: true } }),
      );
    }
  }, [projectId, accept]);

  const probeRef = useRef(probe);
  probeRef.current = probe;
  /** Nothing in use anywhere: there is no server to ask about, so no timer runs at all. */
  const hasInUse = inUse.length > 0;
  useEffect(() => {
    if (!hasInUse) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const arm = (delay: number) => {
      timer = setTimeout(() => {
        void probeRef.current().finally(() => {
          if (!cancelled) arm(probeDelayMs(settledRounds.current));
        });
      }, delay);
    };
    // The first probe is immediate: opening the page is itself a reason to look.
    arm(0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [hasInUse]);

  /** Sends a verb and takes the list it answers with; true when the server took it. */
  const post = async (run: (projectId: string) => Promise<MachinesResponse>): Promise<boolean> => {
    if (projectId === null) return false;
    setPosting(true);
    try {
      accept(await run(projectId));
      setError(null);
      return true;
    } catch (err) {
      setError(failureNode(err, { mask: { hosts: true } }));
      return false;
    } finally {
      setPosting(false);
    }
  };
  /**
   * Retry while the server brings a machine back. A refusal is said in the page's notice and
   * rejects, so the retry status lets the press be made again.
   */
  const retryReconnect = async (machine: MachineInfo): Promise<void> => {
    if (!(await post((project) => api.reconnectMachine(project, machine.id)))) {
      throw new Error("The server did not take the retry.");
    }
  };
  /** Stop retrying, the same way: a failed request is said, and the press can be made again. */
  const stopReconnecting = async (machine: MachineInfo): Promise<void> => {
    if (!(await post((project) => api.stopReconnectingMachine(project, machine.id)))) {
      throw new Error("The server did not take the stop.");
    }
  };

  /** What the server turned down, by machine, as the page's notice says it; null for nothing. */
  const refusals = (answer: MachinesUseResponse): string | null => {
    if (answer.refused.length === 0) return null;
    const byId = new Map(answer.machines.map((machine) => [machine.id, machine.alias]));
    return answer.refused
      .map(({ machineId, why }) => {
        const alias = byId.get(machineId) ?? machineId;
        if (why === "self") return S.machines.refusedSelf(alias);
        if (why === "no-image") return S.machines.noImage;
        return S.machines.refusedUnknown(alias);
      })
      .join(" ");
  };
  const use = (ids: string[], replaceProgram = false) =>
    post(async (project) => {
      const answer = await api.useMachines(project, ids, replaceProgram);
      const refused = refusals(answer);
      // Set after `post` clears the error, by way of the microtask order: post awaits this, so
      // its setError(null) runs first and this one stands.
      if (refused !== null) queueMicrotask(() => setError(refused));
      return answer;
    });
  /** The add dialog's answer: the list as it now stands, and a word on what happened. */
  const added = ({ state: answer, verb, count }: AddedMachines) => {
    accept(answer);
    const refused = refusals(answer);
    setError(refused);
    const landed = count - answer.refused.length;
    if (landed > 0) {
      toastSuccess(
        verb === "use"
          ? S.machines.addDialog.addedInstalling(landed)
          : S.machines.addDialog.added(landed),
      );
    }
  };
  // The four that stop, remove or replace something — the machine's place in this Project, its
  // server, its program, the program installed over itself — are reached only through the
  // confirmation below.
  const deleteMachine = (id: string) => post((project) => api.stopUsingMachines(project, [id]));
  const stopServer = (id: string) => post((project) => api.stopMachine(project, id));
  const uninstall = (id: string, withData: boolean) =>
    post((project) => api.uninstallMachine(project, id, withData));
  const reinstall = (id: string) => use([id], true);
  const runPendingVerb = () => {
    const verb = pendingVerb;
    setPendingVerb(null);
    if (verb === null) return;
    if (verb.kind === "delete") void deleteMachine(verb.id);
    else if (verb.kind === "stop") void stopServer(verb.id);
    else if (verb.kind === "uninstall") void uninstall(verb.id, removeData);
    else if (verb.kind === "reinstall") void reinstall(verb.id);
    else void use(verb.ids);
  };
  const machineOf = (id: string) => machines.find((machine) => machine.id === id);
  const aliasOf = (id: string) => machineOf(id)?.alias ?? id;
  const c = S.machines.confirm;
  /** The confirmation's title, verb, body and tone: stopping or removing is danger, an update primary. */
  const verbPrompt = (() => {
    if (pendingVerb === null) return null;
    switch (pendingVerb.kind) {
      case "delete":
        return {
          title: c.deleteTitle(aliasOf(pendingVerb.id)),
          label: S.machines.card.delete,
          body: c.deleteBody(
            aliasOf(pendingVerb.id),
            machineOf(pendingVerb.id)?.passwordSaved === true,
          ),
          tone: "danger" as const,
        };
      case "stop":
        return {
          title: c.stopTitle(aliasOf(pendingVerb.id)),
          label: S.machines.detail.toolbar.stop,
          body: c.stopBody,
          tone: "danger" as const,
        };
      case "uninstall":
        return {
          title: c.uninstallTitle(aliasOf(pendingVerb.id)),
          label: S.machines.detail.toolbar.uninstall,
          body: c.uninstallBody(programDirOf(machineOf(pendingVerb.id)?.root ?? "")),
          tone: "danger" as const,
        };
      case "reinstall":
        return {
          title: c.reinstallTitle(aliasOf(pendingVerb.id)),
          label: S.machines.detail.toolbar.reinstall,
          body: c.reinstallBody,
          tone: "danger" as const,
        };
      case "updateAll":
        // One machine behind: the confirm names it, as the banner does.
        if (pendingVerb.ids.length === 1)
          return {
            title: c.updateTitle(aliasOf(pendingVerb.ids[0] ?? "")),
            label: S.machines.detail.toolbar.update,
            body: c.updateBody,
            tone: "primary" as const,
          };
        return {
          title: S.machines.updateAll(pendingVerb.ids.length),
          label: S.machines.updateAll(pendingVerb.ids.length),
          body: S.machines.updateAllConfirm(pendingVerb.ids.length),
          tone: "primary" as const,
        };
    }
  })();
  const configure = async (alias: string) => {
    if (projectId === null) return;
    try {
      setHostForm(await api.getSshHost(projectId, alias));
    } catch (err) {
      toastApiError(err);
    }
  };
  /**
   * A new conversation in the machine's temporary workspace — the new-chat page's own draft, its
   * workspace set to the temporary one there, the machine's own default Agent picked by it; this
   * server's card starts one here.
   */
  const startChat = (machine: MachineInfo) =>
    navigate("/chat/new", {
      state:
        machine.local || machine.machineId === null
          ? { workspace: "" }
          : { workspace: "", machineId: machine.machineId },
    });

  /** Every verb the Machine dialog asks for, for one machine. */
  const act = (machine: MachineInfo, verb: MachineVerb) => {
    switch (verb) {
      case "use":
        return void use([machine.id]);
      case "start":
        return void post((project) => api.connectMachine(project, machine.id));
      case "restart":
        return void post((project) => api.restartMachine(project, machine.id));
      case "syncConfig":
        return void post((project) => api.syncMachineConfig(project, machine.id));
      case "configure":
        return void configure(machine.alias);
      case "reconnect":
        return retryReconnect(machine);
      case "stopReconnecting":
        return stopReconnecting(machine);
      case "uninstall":
        setRemoveData(false);
        return setPendingVerb({ kind: "uninstall", id: machine.id });
      default:
        // Stopping its server and reinstalling it interrupt someone: each waits on its confirmation.
        return setPendingVerb({ kind: verb, id: machine.id });
    }
  };

  const image = state === null ? null : imageNotice(state);
  const noImage = image?.kind === "noImage";

  const card = (machine: MachineInfo) => (
    <MachineCard
      key={machine.id}
      machine={machine}
      job={jobFor(jobs, machine.id)}
      imageVersion={imageVersion}
      locale={locale}
      busy={posting}
      onOpen={() => setOpenId(machine.id)}
      onUse={() => startChat(machine)}
      onSyncConfig={() => void post((project) => api.syncMachineConfig(project, machine.id))}
      onDelete={() => setPendingVerb({ kind: "delete", id: machine.id })}
      onRetry={() => retryReconnect(machine)}
      onStopRetry={() => stopReconnecting(machine)}
    />
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* What lasts until someone fixes this server — no build to push, or a checkout whose build
          failed — is a banner across the page, without a close (Degraded service pattern, rule 2). */}
      {noImage && shownError === null && (
        <AlertBanner variant="warning" data-image-notice="noImage">
          <TriangleAlertIcon />
          <AlertDescription>{S.machines.noImage}</AlertDescription>
        </AlertBanner>
      )}
      {image?.kind === "buildFailed" && shownError === null && (
        <AlertBanner variant="warning" data-image-notice="buildFailed">
          <TriangleAlertIcon />
          <AlertDescription>
            <p>
              {toldNode(S.machines.checkoutImageFailed, {
                what: "the image build for a checkout failed",
                detail: image.detail,
              })}
            </p>
            {/* The build's own last lines: where pnpm, vite or the packer said what went wrong. */}
            <pre className={`mt-1 max-h-40 overflow-auto break-words whitespace-pre-wrap ${MONO}`}>
              {image.detail}
            </pre>
          </AlertDescription>
        </AlertBanner>
      )}
      {/* The frame every top-level page shares: one width, one padding ladder, the scrollbar's
          room reserved, so the title stands where the Agents and Plugins pages put theirs. */}
      <PageFrame>
        {/* The notices belong to the header: they sit under the title, and the list keeps one gap
            below whichever block ends the header. */}
        <div className="flex flex-col gap-4">
          <PageHeader>
            <PageHeaderContent>
              <PageHeaderTitle>{S.machines.pageTitle}</PageHeaderTitle>
            </PageHeaderContent>
            <PageHeaderActions>
              {/* At the end of the title row, as the Agents and Plugins pages put theirs. */}
              <Button
                size="sm"
                data-action="add-machine"
                disabled={state === null || noImage}
                onClick={() => setAdding(true)}
              >
                <PlusIcon />
                {S.machines.add}
              </Button>
            </PageHeaderActions>
          </PageHeader>
          <div className="flex flex-col gap-3 empty:hidden">
            {error !== null && (
              <Alert variant="destructive">
                <CircleAlertIcon />
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            {account.error !== null && (
              <ReadFailed
                title={state === null ? S.readFailed.machines : S.readFailed.stale}
                cause={account.cause}
                context={{ what: "the machines could not be read", mask: { hosts: true } }}
                onRetry={refresh}
              />
            )}
            {/* Machines on another build than this server's, in the one notice shape every page's
              "update all" takes: the count, the update behind a confirmation, and a way to put it
              down while the same machines stay behind. */}
            {notice !== null && (
              <Alert variant="info" data-todo-notice="">
                <RefreshCwIcon aria-hidden />
                <AlertTitle className="font-normal">
                  {S.machines.updateNotice(
                    notice.ids.map(
                      (id) => state?.machines.find((machine) => machine.id === id)?.alias ?? id,
                    ),
                  )}
                </AlertTitle>
                <AlertAction className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    data-action="update-all"
                    disabled={posting || pending}
                    onClick={() => setPendingVerb({ kind: "updateAll", ids: notice.ids })}
                  >
                    {S.machines.updateNow}
                  </Button>
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={S.todo.dismiss}
                          onClick={() => setDismissed((prev) => new Set([...prev, ...notice.keys]))}
                        />
                      }
                    >
                      <XIcon />
                    </TooltipTrigger>
                    <TooltipContent>{S.todo.dismiss}</TooltipContent>
                  </Tooltip>
                </AlertAction>
              </Alert>
            )}
          </div>
        </div>
        <div>
          {state === null ? (
            // A failed read says so above, with nothing below pretending to load. Whoever is no
            // admin has no list to wait for: nothing was asked.
            shownError === null &&
            (account.settled ? (
              <Empty className="border border-dashed">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <ServerIcon />
                  </EmptyMedia>
                  <EmptyTitle>{S.machines.adminOnly}</EmptyTitle>
                </EmptyHeader>
              </Empty>
            ) : (
              <MachineListLoading />
            ))
          ) : (
            <div className="flex flex-col gap-3">
              {/* A machine added or deleted enters and leaves as a list row, and the cards around
                  it close up (the kit's MotionList). */}
              <ItemGroup className="relative gap-3">
                {local !== null && card(local)}
                <MotionList>
                  {inUse.map((machine) => (
                    <MotionItem key={machine.id}>{card(machine)}</MotionItem>
                  ))}
                </MotionList>
              </ItemGroup>
              {inUse.length === 0 && (
                <Empty className="border border-dashed">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <ServerIcon />
                    </EmptyMedia>
                    <EmptyTitle>{S.machines.noneInUse}</EmptyTitle>
                    <EmptyDescription>{S.machines.sshHint}</EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={noImage}
                      onClick={() => setAdding(true)}
                    >
                      <PlusIcon />
                      {S.machines.add}
                    </Button>
                  </EmptyContent>
                </Empty>
              )}
            </div>
          )}
        </div>
      </PageFrame>
      <DialogPresence
        when={projectId !== null && state !== null && adding ? { projectId, state } : null}
      >
        {({ projectId, state }, presence) => (
          <AddMachineDialog
            {...presence}
            projectId={projectId}
            state={state}
            onClose={() => setAdding(false)}
            onAdded={added}
          />
        )}
      </DialogPresence>
      <DialogPresence
        when={projectId !== null && hostForm !== null ? { projectId, hostForm } : null}
      >
        {({ projectId, hostForm }, presence) => (
          <SshHostDialog
            {...presence}
            key={hostForm.alias}
            host={hostForm}
            projectId={projectId}
            onClose={() => setHostForm(null)}
            onSaved={(next) => {
              accept(next);
              setError(null);
              setHostEpoch((epoch) => epoch + 1);
            }}
          />
        )}
      </DialogPresence>
      {/* No modal over a modal: while the ssh host's form is open the sheet steps aside, and it
            comes back when the form closes. */}
      <DialogPresence
        when={
          projectId !== null && openMachine !== null && hostForm === null
            ? { projectId, openMachine }
            : null
        }
      >
        {({ projectId, openMachine }, presence) => (
          <MachineDetailDialog
            {...presence}
            projectId={projectId}
            hostEpoch={hostEpoch}
            machine={openMachine}
            job={jobFor(jobs, openMachine.id)}
            imageVersion={imageVersion}
            locale={locale}
            error={shownError}
            busy={posting}
            noImage={noImage}
            onAct={(verb) => act(openMachine, verb)}
            onClose={() => setOpenId(null)}
          />
        )}
      </DialogPresence>
      {/* Every verb that asks first — the notice's update of all of them included — opens this
            one confirmation by setting `pendingVerb`, and only its confirm runs the verb. */}
      <DialogPresence
        when={pendingVerb !== null && verbPrompt !== null ? { pendingVerb, verbPrompt } : null}
      >
        {({ pendingVerb, verbPrompt }, presence) => (
          <VerbConfirm
            {...presence}
            title={verbPrompt.title}
            body={verbPrompt.body}
            label={verbPrompt.label}
            tone={verbPrompt.tone}
            onClose={() => setPendingVerb(null)}
            onConfirm={runPendingVerb}
          >
            {/* An uninstall keeps the machine's data unless asked: the box says where it lives. */}
            {pendingVerb.kind === "uninstall" && (
              <Field orientation="horizontal" data-field="removeData">
                <Checkbox
                  id="machine-remove-data"
                  checked={removeData}
                  onCheckedChange={(on) => setRemoveData(on)}
                />
                <FieldContent>
                  <FieldLabel htmlFor="machine-remove-data">
                    {S.machines.confirm.removeData}
                  </FieldLabel>
                  <FieldDescription>
                    <span className={`block break-all ${MONO}`}>
                      {machineOf(pendingVerb.id)?.root ?? ""}
                    </span>
                    <span className="block">{S.machines.confirm.removeDataWarning}</span>
                  </FieldDescription>
                </FieldContent>
              </Field>
            )}
          </VerbConfirm>
        )}
      </DialogPresence>
    </div>
  );
}

/** How many placeholder rows stand in while the list loads. */
const PLACEHOLDERS = 3;

/**
 * While the list has not been read: rows of the machine row's own parts in `Skeleton`s — the
 * icon, the title and facts, the actions — so nothing moves when the machines arrive.
 */
function MachineListLoading() {
  return (
    <ItemGroup className="gap-3" aria-busy="true">
      {Array.from({ length: PLACEHOLDERS }, (_, i) => (
        <Item key={i} variant="outline">
          <ItemMedia variant="icon">
            <Skeleton className="size-full" />
          </ItemMedia>
          <ItemContent>
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-56" />
          </ItemContent>
          <ItemActions>
            <Skeleton className="h-7 w-36" />
          </ItemActions>
        </Item>
      ))}
    </ItemGroup>
  );
}

/**
 * The one confirmation every verb that stops, removes or replaces something asks through (kit
 * `AlertDialog`): its title, what happens in words, and the verb in the destructive look — or the
 * default look for an update. Only `onConfirm` runs the verb.
 */
function VerbConfirm({
  open = true,
  onOpenChangeComplete,
  title,
  body,
  label,
  tone,
  onClose,
  onConfirm,
  children,
}: {
  title: string;
  body: string;
  label: string;
  tone: "danger" | "primary";
  onClose: () => void;
  onConfirm: () => void;
  children?: ReactNode;
} & DialogPresenceProps) {
  return (
    <AlertDialog
      open={open}
      onOpenChangeComplete={onOpenChangeComplete}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{body}</AlertDialogDescription>
        </AlertDialogHeader>
        {children}
        <AlertDialogFooter>
          <AlertDialogCancel>{S.common.cancel}</AlertDialogCancel>
          <AlertDialogAction
            variant={tone === "danger" ? "destructive" : "default"}
            data-action="confirm"
            onClick={onConfirm}
          >
            {label}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
