/**
 * Settings › Agent access: what an Agent may touch in a new conversation, and the browser it
 * uses. An administrator decides the default and has what is for experts folded at the end;
 * everyone else reads what holds for them, and keeps what is theirs (their browser, their paired
 * Chromes). A sandbox backend's options are a sub-page (`access/<package>`).
 */
import { useLayoutEffect, useState, type ReactNode } from "react";
import { cn } from "@prismshadow/penguin-kit";
import { S, useSessionsIfAny } from "@prismshadow/penguin-web/internal";
import {
  SandboxBackends,
  SandboxBackendPage,
  SandboxGroup,
  sandboxBackends,
  usePluginPages,
} from "../../plugins-pages";
import { ConfigMachinePicker, SettingsUnread } from "../../plugins-section";
import { ContributedPart } from "../contributed";
import { SettingsFold } from "../fold";
import type { PageProps } from "../page";
import { PermissionGuard } from "./permission-guard";
import { AccessSettings } from "./settings";
import { StartCard, StartWaiting } from "./start-card";
import { T } from "./strings";
import { useStart } from "./use-start";

/** The contributed parts this page places itself, and those its own browser part stands for. */
export const PLACES: readonly string[] = [
  "browserAccess",
  "browserBackend",
  "browser",
  "chromeExtension",
];

export function AccessPage(props: PageProps) {
  return props.model.viewer.isAdmin ? <AdminAccess {...props} /> : <MemberAccess {...props} />;
}

/** The first card's place while it is read, which tells the page so. */
function Waiting({ onWait }: { onWait: (waits: boolean) => void }) {
  useLayoutEffect(() => {
    onWait(true);
    return () => onWait(false);
  }, [onWait]);
  return <StartWaiting />;
}

/**
 * What follows the first card. Only the answer says how tall that card is (its notes, its columns),
 * so the rest shows once it is there: nothing under it moves away from a pointer. A link to one of
 * these rows waits for that too (`data-arriving`, settings-anchor.ts).
 */
function AfterStart({ waits, children }: { waits: boolean; children: ReactNode }) {
  return (
    <div data-arriving={waits || undefined} className={cn("contents", waits && "invisible")}>
      {children}
    </div>
  );
}

function AdminAccess({ machine, model }: PageProps) {
  const { pages, retry } = usePluginPages(model);
  /** The fold's room for the sandbox's own settings, which are read and saved with the cards above. */
  const [fold, setFold] = useState<HTMLElement | null>(null);
  /** The backends the settings already name with a link to their page. */
  const [named, setNamed] = useState<readonly string[]>([]);
  const [waits, setWaits] = useState(false);
  return (
    <PermissionGuard>
      <SandboxGroup
        machine={machine}
        retry={retry}
        waiting={<Waiting onWait={setWaits} />}
        layout={(group) => <AccessSettings group={group} fold={fold} onNamed={setNamed} />}
      />
      <AfterStart waits={waits}>
        <ContributedPart page="access" name="browserAccess" model={model} />
        <ContributedPart page="access" name="chromeExtension" model={model} />
        <SettingsFold id="access-advanced" title={S.settingsPage.advanced} holds={T.advancedHolds}>
          <div ref={setFold} className="contents" />
          <SandboxBackends pages={sandboxBackends(pages).filter((p) => !named.includes(p.key))} />
        </SettingsFold>
      </AfterStart>
    </PermissionGuard>
  );
}

const NO_MACHINES: readonly string[] = [];

function MemberAccess({ model }: PageProps) {
  const sessions = useSessionsIfAny();
  const machineIds = sessions?.machineIds ?? NO_MACHINES;
  const nameOf = (id: string) => sessions?.machineLabels.get(id) ?? id;
  const [machine, setMachine] = useState<string | null>(null);
  const { read, project, reload } = useStart(machine);
  return (
    <>
      {machineIds.length > 0 && (
        <ConfigMachinePicker
          machine={machine}
          machineIds={machineIds}
          nameOf={nameOf}
          disabled={false}
          onPick={setMachine}
        />
      )}
      {read.state === "reading" && <StartWaiting />}
      {read.state === "failed" && (
        <SettingsUnread
          name={machine === null ? S.plugins.thisServer : nameOf(machine)}
          reason={read.reason}
          onRetry={reload}
        />
      )}
      {read.state === "ready" && (
        <StartCard defaults={read.defaults} projectName={project?.name ?? ""} editing={null} />
      )}
      <AfterStart waits={read.state === "reading"}>
        <ContributedPart page="access" name="browserAccess" model={model} />
      </AfterStart>
    </>
  );
}

export function AccessSubPage({ sub, machine, model }: PageProps) {
  return (
    <PermissionGuard>
      <SandboxBackendPage name={sub.join("/")} machine={machine} model={model} />
    </PermissionGuard>
  );
}
