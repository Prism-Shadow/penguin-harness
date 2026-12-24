/**
 * What an Agent may do in a new conversation, a permission a row and a default a column. Someone
 * who can change the default chooses it by its column; everyone else has the one column that holds
 * for them, and is told who decides. Above all of it stands the warning that
 * nothing here can enforce the default, so that every command is refused.
 */
import { useId, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { TriangleAlertIcon } from "lucide-react";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
  Button,
  Skeleton,
  cn,
} from "@prismshadow/penguin-kit";
import { S, localizedText } from "@prismshadow/penguin-web/internal";
import type { ChatDefaultsDto, SessionSandbox } from "@prismshadow/penguin-server/api";
import { webLocale } from "@prismshadow/penguin-web-plugin";
import { ConfirmDialog, SettingsBlock, SettingsCard } from "../../settings-kit";
import { settingsReturnPath } from "../../settings-runtime";
import { PermissionList, type Column } from "./permission-list";
import { alsoOf, confines, loosened, permissionsOf, type Start } from "./permissions";
import {
  cardBlock,
  cardPresets,
  chosenPreset,
  refusal,
  startBlock,
  startOf,
  startWith,
  type Preset,
} from "./start";
import { T } from "./strings";

/** What an administrator can do with the default, as the sandbox's settings take it. */
export interface StartEditing {
  /** The stored default's row, when the settings name one. */
  stored: string | undefined;
  /** The machine's hidden paths and closed temporary folders, which every confining row keeps. */
  extras: Pick<Start, "hidesPaths" | "closedTemp">;
  busy: boolean;
  /** Makes `preset` the default; resolves once new conversations start from it, or it was refused. */
  choose: (preset: Preset) => Promise<unknown>;
  /** Offers the backend this system takes, when one is there to install. */
  install?: (() => void) | undefined;
  /** Loads again the backends that failed their check. */
  check?: (() => void) | undefined;
}

/** The column of a default no preset gives. */
const OWN = "own:current";

const nameOf = (preset: Preset) => localizedText(webLocale(), preset.name, preset.nameZh);

/** Why nothing runs, and what puts it right. */
export function RefusedWarning({
  sandbox,
  editing,
}: {
  sandbox: SessionSandbox;
  editing: StartEditing | null;
}) {
  const why = refusal(sandbox);
  const text = why.why === "failed" ? T.refused.failed(why.name, why.reason) : T.refused[why.why];
  const act: { label: string; run: () => void } | null =
    why.why === "none" && editing?.install !== undefined
      ? { label: T.refused.install, run: editing.install }
      : why.why === "failed" && editing?.check !== undefined
        ? { label: T.refused.check, run: editing.check }
        : null;
  return (
    <Alert variant="warning">
      <TriangleAlertIcon />
      <AlertTitle>{T.refused.title}</AlertTitle>
      <AlertDescription>
        {text}
        {editing === null && `${T.gap}${T.refused.member}`}
      </AlertDescription>
      {act !== null && (
        <AlertAction>
          <Button size="sm" variant="outline" disabled={editing?.busy} onClick={act.run}>
            {act.label}
          </Button>
        </AlertAction>
      )}
    </Alert>
  );
}

/** The lines that say what the next step lets through. */
export function LoosenedLines({ from, to }: { from: Start; to: Start }) {
  const lines = loosened(from, to).map((what): string =>
    what === "files"
      ? T.loosen.files[to.mode]
      : what === "network"
        ? T.loosen.network[to.network]
        : what === "asks"
          ? T.loosen.asks[to.approval]
          : T.loosen.hidden,
  );
  return (
    <>
      <ul className="flex list-disc flex-col gap-1 ps-4">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p>{T.loosen.everyone}</p>
    </>
  );
}

export function StartCard({
  defaults,
  projectName,
  editing,
}: {
  defaults: ChatDefaultsDto;
  projectName: string;
  /** Null for someone who can't change the default. */
  editing: StartEditing | null;
}) {
  const navigate = useNavigate();
  const levelId = useId();
  /** The default just chosen, until the server's own answer is on screen. */
  const [pending, setPending] = useState<Preset | null>(null);
  /** One that lets more through, waiting for the answer. */
  const [asking, setAsking] = useState<Preset | null>(null);
  const sandbox = defaults.sandbox;
  if (sandbox === undefined) return null;

  const stored = chosenPreset(sandbox, editing?.stored);
  const chosen = pending ?? stored;
  const extras = editing?.extras ?? { hidesPaths: false, closedTemp: false };
  const now = startOf(sandbox);
  const start = pending === null ? now : startWith(sandbox, pending, extras);
  const pin = defaults.approvalMode;
  /** With what the Project on screen pins for its own conversations. */
  const held = { ...start, approval: pin ?? start.approval };

  const choose = async (preset: Preset) => {
    if (editing === null) return;
    setPending(preset);
    await editing.choose(preset);
    setPending(null);
  };
  const pick = (id: string) => {
    const preset = cardPresets(sandbox, chosen).find((p) => p.id === id);
    if (preset === undefined || editing === null || editing.busy || preset.id === chosen?.id)
      return;
    if (loosened(now, startWith(sandbox, preset, extras)).length > 0) setAsking(preset);
    else void choose(preset);
  };

  // One not in use says what it gives where a backend holds it; choosing it offers one.
  const starts: { preset: Preset | null; start: Start }[] =
    editing === null
      ? [{ preset: chosen, start: held }]
      : [
          ...(chosen === null ? [{ preset: null, start }] : []),
          ...cardPresets(sandbox, chosen).map((preset) => ({
            preset,
            start:
              preset.id === chosen?.id
                ? start
                : { ...startWith(sandbox, preset, extras), refused: false },
          })),
        ];
  const columns = starts.map(({ preset, start: from }): Column => {
    const may = permissionsOf(from);
    if (preset === null) return { id: OWN, name: editing === null ? T.level : T.own, may };
    const block = editing === null ? null : cardBlock(sandbox, preset, extras.hidesPaths);
    return {
      id: preset.id,
      name: nameOf(preset),
      note:
        block !== null
          ? T.blocked[block]
          : editing !== null && preset.id === "workspace-write"
            ? T.recommended
            : undefined,
      may,
      disabled: block !== null && preset.id !== chosen?.id,
    };
  });

  const notes: ReactNode[] = alsoOf(starts.map((s) => s.start)).map((key) => (
    <span key={key}>{T.also[key]}</span>
  ));
  /** The columns that stand for more than this machine can hold yet. */
  const backendless = starts.flatMap(({ preset }) =>
    editing !== null &&
    preset !== null &&
    startBlock(sandbox, preset, extras.hidesPaths) === "no-backend"
      ? [nameOf(preset)]
      : [],
  );
  if (backendless.length > 0) {
    notes.unshift(<span key="backend">{T.needsBackend(backendless)}</span>);
  }
  if (pin !== undefined && pin !== start.approval) {
    notes.push(
      <span key="pin">
        {T.pinned(projectName, S.chat.approvalModeNames[pin] ?? pin)}{" "}
        <Button
          variant="link"
          size="sm"
          className="h-auto p-0 text-xs"
          onClick={() =>
            void navigate(`${settingsReturnPath().split(/[?#]/)[0]}?projectSettings=defaults`)
          }
        >
          {T.pinnedOpen}
        </Button>
      </span>,
    );
  }
  if (!start.refused && ["always-ask", "read-only"].includes(pin ?? start.approval)) {
    notes.push(<span key="unattended">{T.unattended}</span>);
  }

  return (
    <>
      {start.refused && <RefusedWarning sandbox={sandbox} editing={editing} />}
      <SettingsCard
        anchor="access-level"
        title={T.title}
        footnote={editing === null ? undefined : T.scope}
      >
        <SettingsBlock anchor="access-permissions" className="@container flex flex-col gap-3 py-4">
          <span id={levelId} className="sr-only">
            {T.level}
          </span>
          <PermissionList
            labelledBy={levelId}
            chosen={chosen?.id ?? OWN}
            columns={columns}
            onPick={editing === null ? undefined : pick}
          />
          {editing === null && (
            <p className="text-sm text-pretty">
              {chosen === null ? T.memberCustom : T.member(nameOf(chosen))}
              {T.gap}
              {confines(now) ? T.memberHeld : T.memberOwn}
            </p>
          )}
          {notes.length > 0 && (
            <p className="flex flex-col gap-1 text-xs text-pretty text-muted-foreground">{notes}</p>
          )}
        </SettingsBlock>
      </SettingsCard>
      <ConfirmDialog
        open={asking !== null}
        title={asking === null ? "" : T.loosen.title(nameOf(asking))}
        tone="default"
        onClose={() => setAsking(null)}
        onConfirm={() => {
          if (asking !== null) void choose(asking);
          setAsking(null);
        }}
        confirmLabel={asking === null ? "" : T.loosen.yes(nameOf(asking))}
        cancelLabel={S.common.cancel}
      >
        {asking !== null && <LoosenedLines from={now} to={startWith(sandbox, asking, extras)} />}
      </ConfirmDialog>
    </>
  );
}

/** The list's place while the server answers. */
export function StartWaiting() {
  return (
    <SettingsCard title={T.title}>
      <SettingsBlock className="flex flex-col gap-4 py-4">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <Skeleton key={i} aria-hidden className="h-6 rounded-md" />
        ))}
      </SettingsBlock>
    </SettingsCard>
  );
}
