/**
 * The row under the box: where the message goes (the page's `details`), the permission, then what
 * answers it: the model with its thinking level in one menu, and how full the context is.
 *
 * As it narrows one thing after the other gives way (`data-leave`, `data-shorten`): the machine's
 * word, the Agent's, the permission's, the level, the model's family, the folder down to its icon,
 * then the model's name and the word for a machine out of reach. The gauge always stays.
 */
import { memo, useEffect, useState } from "react";
import type { ModelInfo } from "@prismshadow/penguin-server/api";
import {
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  PromptInputDetails,
  cn,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import {
  ModelCatalogSelect,
  ModelWords,
  ThinkingLevelChoices,
  modelLabel,
  thinkingLevelSuffix,
} from "@prismshadow/penguin-web/internal-hub";

import { DetailTip } from "../body/detail-tip";
import { ContextGauge } from "../context-gauge";
import { sessionModelPickerDisabled } from "../model-switch";
import { PermissionSelect } from "../permission-select";
import type { ChatInputProps } from "./props";

/** How long the row waits for a read that neither answers nor fails. */
const ROW_WAIT_MS = 5000;

/** The row shows once, when all its words have been read: each one that comes moves the others. */
function useRowStands(read: boolean): boolean {
  const [stands, setStands] = useState(read);
  if (read && !stands) setStands(true);
  useEffect(() => {
    if (stands) return;
    const timer = setTimeout(() => setStands(true), ROW_WAIT_MS);
    return () => clearTimeout(timer);
  }, [stands]);
  return stands || read;
}

export type DetailsActions = Pick<
  ChatInputProps,
  | "onChangePermission"
  | "onReadPermission"
  | "onChangeModel"
  | "onPickSessionModel"
  | "onChangeThinkingLevel"
  | "onChangeTurnThinkingLevel"
  | "onChangeCompactionLimit"
>;

type Shown = Pick<
  ChatInputProps,
  | "details"
  | "detailsRead"
  | "approvalMode"
  | "approvalModes"
  | "sandbox"
  | "modeSaving"
  | "machineId"
  | "modelRef"
  | "models"
  | "defaultModel"
  | "status"
  | "thinkingLevel"
  | "turnThinkingLevel"
  | "contextNow"
  | "contextStale"
  | "contextWindow"
  | "compactionLimit"
  | "sessionId"
>;

/** The model and its level: a menu of both, of the level alone, or two words. */
function Model({
  modelRef,
  models,
  modelRow,
  defaultModel,
  status,
  thinkingLevel = null,
  turnThinkingLevel = "",
  busy,
  actions,
}: Shown & { modelRow: ModelInfo | undefined; busy: boolean; actions: DetailsActions }) {
  // A draft picks both for its Agent, a conversation for itself, a subagent the level alone.
  const isDraft = actions.onChangeModel !== undefined;
  const onPick = actions.onChangeModel ?? actions.onPickSessionModel;
  const level = isDraft ? thinkingLevel : turnThinkingLevel;
  const onChangeLevel = isDraft
    ? models && actions.onChangeThinkingLevel
    : actions.onChangeTurnThinkingLevel;
  const suffix = onChangeLevel ? thinkingLevelSuffix(modelRow, level) : undefined;
  const levels =
    suffix === undefined
      ? undefined
      : (close?: () => void) => (
          <ThinkingLevelChoices
            value={level}
            row={modelRow}
            disabled={busy}
            onChange={(level, sameUpstream) => {
              // The change may be confirmed in a dialog first: the menu goes before that.
              close?.();
              onChangeLevel!(level, sameUpstream);
            }}
          />
        );
  if (models && onPick) {
    return (
      <ModelCatalogSelect
        variant="plain"
        models={models}
        value={modelRef}
        {...(defaultModel !== undefined ? { defaultModel } : {})}
        onChange={onPick}
        disabled={busy}
        // The level can change while the Agent works, so the menu opens; the model cannot.
        {...(!isDraft && sessionModelPickerDisabled(status)
          ? { held: S.chat.modelSwitchInSessionHeld }
          : {})}
        {...(isDraft ? { emptyLabel: S.chat.chooseModel } : {})}
        {...(suffix !== undefined ? { suffix } : {})}
        {...(levels ? { foot: levels } : {})}
      />
    );
  }
  const label = modelRow ? modelLabel(modelRow) : (modelRef?.modelId ?? "…");
  const name = suffix ? `${label} ${suffix}` : label;
  const words = (
    <ModelWords
      provider={modelRef?.provider ?? "custom"}
      modelId={modelRef?.modelId ?? ""}
      label={label}
      {...(suffix !== undefined ? { level: suffix } : {})}
    />
  );
  if (!levels) {
    return (
      <DetailTip name={name}>
        <span data-shorten="6" className="ms-auto max-w-96">
          {words}
        </span>
      </DetailTip>
    );
  }
  return (
    <Popover>
      <DetailTip name={name} does={S.chat.thinkingLevel}>
        <PopoverTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              data-shorten="6"
              aria-label={`${name}, ${S.chat.thinkingLevel}`}
              className="ms-auto max-w-96"
            />
          }
        >
          {words}
        </PopoverTrigger>
      </DetailTip>
      <PopoverContent side="top" align="end" className="w-auto p-1.5">
        {levels()}
      </PopoverContent>
    </Popover>
  );
}

export const DetailsRow = memo(function DetailsRow({
  direction,
  agentName,
  ...props
}: Shown & {
  modelRow: ModelInfo | undefined;
  busy: boolean;
  direction: "up" | "down";
  agentName: string;
  actions: DetailsActions;
}) {
  const { actions, contextWindow, compactionLimit, sessionId } = props;
  const rowStands = useRowStands(props.detailsRead ?? true);
  return (
    <PromptInputDetails
      aria-busy={!rowStands || undefined}
      className={cn(
        "transition-[opacity,visibility] duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast)",
        !rowStands && "invisible opacity-0",
      )}
    >
      {props.details}
      <PermissionSelect
        approvalMode={props.approvalMode}
        approvalModes={props.approvalModes}
        sandbox={props.sandbox}
        onChange={actions.onChangePermission}
        disabled={props.modeSaving}
        direction={direction}
        machineId={props.machineId}
        {...(actions.onReadPermission ? { onReadAgain: actions.onReadPermission } : {})}
      />
      <Model {...props} />
      {/* A draft has no context yet. */}
      {!actions.onChangeModel && (
        <ContextGauge
          now={props.contextNow}
          unknown={props.contextStale ?? false}
          {...(contextWindow !== undefined ? { window: contextWindow } : {})}
          {...(compactionLimit !== undefined ? { compactionLimit } : {})}
          {...(sessionId !== undefined ? { sessionId } : {})}
          agentName={agentName}
          {...(actions.onChangeCompactionLimit
            ? { onChangeCompactionLimit: actions.onChangeCompactionLimit }
            : {})}
        />
      )}
    </PromptInputDetails>
  );
});
