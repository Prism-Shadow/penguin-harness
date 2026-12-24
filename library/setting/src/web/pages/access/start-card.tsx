/**
 * What an Agent may touch in a new conversation: the four areas, in words and with a mark each, and
 * under them the default permission that decides them. Someone who can change the default has it as
 * cards; everyone else is told what it is and who decides. Above all of it stands the warning that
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
import { PictureChoice, PictureChoices } from "../../picture-choice";
import { ConfirmDialog, SettingsBlock, SettingsCard } from "../../settings-kit";
import { settingsReturnPath } from "../../settings-runtime";
import {
  areasOf,
  cardBlock,
  cardPresets,
  chosenPreset,
  loosened,
  refusal,
  shortOf,
  startOf,
  startWith,
  type Area,
  type Preset,
  type Start,
} from "./areas";
import { AREA_ICON, LevelPicture, OpenMark, TINT } from "./pictures";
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

const nameOf = (preset: Preset) => localizedText(webLocale(), preset.name, preset.nameZh);

function AreaTile({ area }: { area: Area }) {
  const Icon = AREA_ICON[area.key];
  return (
    <li
      className={cn(
        "flex min-w-0 gap-3 rounded-lg p-3 transition-colors duration-(--duration-state)",
        TINT[area.open],
      )}
    >
      <Icon aria-hidden size={20} strokeWidth={1.75} trigger="none" className="mt-0.5 shrink-0" />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-xs text-muted-foreground">{T.areas[area.key]}</span>
        <span className="flex items-start gap-1.5 text-sm font-medium text-pretty">
          {T.says[area.says]}
          <span className="flex h-lh items-center">
            <OpenMark open={area.open} />
          </span>
        </span>
      </span>
    </li>
  );
}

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
        {editing === null && <> {T.refused.member}</>}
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
  /** The card just chosen, until the server's own answer is on screen. */
  const [pending, setPending] = useState<Preset | null>(null);
  /** A card that lets more through, waiting for the answer. */
  const [asking, setAsking] = useState<Preset | null>(null);
  const sandbox = defaults.sandbox;
  if (sandbox === undefined) return null;

  const stored = chosenPreset(sandbox, editing?.stored);
  const chosen = pending ?? stored;
  const extras = editing?.extras ?? { hidesPaths: false, closedTemp: false };
  const now = startOf(sandbox);
  const start = pending === null ? now : startWith(sandbox, pending, extras);
  const pin = defaults.approvalMode;
  const { areas, also } = areasOf({ ...start, approval: pin ?? start.approval });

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

  const notes: ReactNode[] = also.map((key) => <span key={key}>{T.also[key]}</span>);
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
        anchor="access-areas"
        title={T.title}
        footnote={editing === null ? undefined : T.scope}
      >
        <SettingsBlock className="@container flex flex-col gap-2.5 py-4">
          <ul aria-live="polite" className="grid gap-2 @md:grid-cols-2">
            {areas.map((area) => (
              <AreaTile key={area.key} area={area} />
            ))}
          </ul>
          {notes.length > 0 && (
            <p className="flex flex-col gap-1 text-xs text-pretty text-muted-foreground">{notes}</p>
          )}
        </SettingsBlock>
        <SettingsBlock anchor="access-level" className="@container flex flex-col gap-3 py-4">
          <span id={levelId} className="text-sm">
            {T.level}
          </span>
          {editing === null ? (
            <p className="flex flex-col gap-1 text-sm text-pretty text-muted-foreground">
              <span>{chosen === null ? T.memberCustom : T.member(nameOf(chosen))}</span>
              <span>{T.memberOwn}</span>
            </p>
          ) : (
            <>
              {chosen === null && <p className="text-sm text-muted-foreground">{T.custom}</p>}
              <PictureChoices
                value={chosen?.id ?? ""}
                onChange={pick}
                labelledBy={levelId}
                className="grid-cols-2 gap-x-3 gap-y-4 @lg:grid-cols-4"
              >
                {cardPresets(sandbox, chosen).map((preset) => {
                  const block = cardBlock(sandbox, preset, extras.hidesPaths);
                  const short =
                    T.short[shortOf({ mode: preset.mode, approval: preset.approvalMode })];
                  const note =
                    block !== null
                      ? T.blocked[block]
                      : preset.id === "workspace-write"
                        ? T.recommended(short)
                        : short;
                  return (
                    <PictureChoice
                      key={preset.id}
                      value={preset.id}
                      name={nameOf(preset)}
                      note={note}
                      disabled={block !== null && preset.id !== chosen?.id}
                      className="h-24"
                    >
                      <LevelPicture
                        areas={
                          areasOf({ ...startWith(sandbox, preset, extras), refused: false }).areas
                        }
                      />
                    </PictureChoice>
                  );
                })}
              </PictureChoices>
            </>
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

/** The card's place while the server answers. */
export function StartWaiting() {
  return (
    <SettingsCard title={T.title}>
      <SettingsBlock className="@container py-4">
        <div aria-hidden className="grid gap-2 @md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-16 rounded-lg" />
          ))}
        </div>
      </SettingsBlock>
      <SettingsBlock className="py-4">
        <Skeleton aria-hidden className="h-40 rounded-lg" />
      </SettingsBlock>
    </SettingsCard>
  );
}
