import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useNavigate } from "react-router";
import { useWindowShown } from "../app-window";
import type { ModelRefDto, ModelsResponse } from "@prismshadow/penguin-server/api";
import {
  api,
  CHAT_MODEL_MESSAGE,
  CHAT_MODEL_REPLY,
  OPEN_MODEL_SETTINGS_MESSAGE,
  sameModelRef,
  rememberProject,
  S,
  effectiveThinkingLevel,
  ModelPickerModal,
  modelLabel,
  appliedLevel,
  isOnOffLadder,
  offersThinkingChoice,
  pickerLevelLabel,
  pickerLevels,
  thinkingOnOffNames,
} from "@prismshadow/penguin-web/internal";
import { modelMarkData, type ModelMarkData } from "@prismshadow/penguin-web/internal-hub";

type Choice = ModelRefDto & { label: string; mark?: ModelMarkData | null };
type Request = { id: string; op: "choose" | "get"; current: ModelRefDto | null };
type ThinkingOptions = {
  defaultLevel: string;
  title: string;
  names: Readonly<Record<string, string>>;
  options: Array<{ value: string; label: string }>;
};
type Answer =
  | { thinking: ThinkingOptions }
  | { opened: true }
  | { accepted: true }
  | { model: Choice | null }
  | { error: string };

/** The chosen model for the page's button: its name, and its mark in the ink of the text beside it. */
export function choiceOf(row: ModelRefDto & Parameters<typeof modelLabel>[0]): Choice {
  const { provider, modelId } = row;
  const label = modelLabel(row);
  const mark = modelMarkData(provider, modelId, label);
  return {
    provider,
    modelId,
    label,
    ...(mark !== undefined && { mark: mark && { ...mark, color: null } }),
  };
}

/** The `{ provider, modelId }` a page named, or null for anything else. */
function modelRefOf(value: unknown): ModelRefDto | null {
  const ref = value as { provider?: unknown; modelId?: unknown } | null;
  return typeof ref?.provider === "string" && typeof ref.modelId === "string"
    ? { provider: ref.provider, modelId: ref.modelId }
    : null;
}

/**
 * Answers the page SDK's `chooseChatModel()` and `getChatModel()` for this frame alone: a
 * `penguin:chat-model` request the page posts to its parent, taken only from this frame's window
 * (as `penguin:fill-app` is), acknowledged at once and answered on its id. Only the chosen model's
 * public identity leaves the dialog.
 */
export function WorkbenchModelPicker({
  frame,
  agentId,
  projectId,
  machineId,
}: {
  frame: RefObject<HTMLIFrameElement | null>;
  agentId: string;
  projectId: string;
  machineId: string | null;
}) {
  const navigate = useNavigate();
  const shown = useWindowShown();
  const open = useRef<Request | null>(null);
  const [picker, setPicker] = useState<{ catalog: ModelsResponse; request: Request } | null>(null);
  const answer = useCallback(
    (id: string, reply: Answer) =>
      // The frame is this app's own origin; the answer names a model, nothing more.
      frame.current?.contentWindow?.postMessage({ type: CHAT_MODEL_REPLY, id, ...reply }, "*"),
    [frame],
  );
  useEffect(() => {
    const iframe = frame.current;
    if (!iframe) return;
    /** An open picker answers as dismissed when its page reloads, or a newer request replaces it. */
    const dismiss = () => {
      if (open.current) answer(open.current.id, { model: null });
      open.current = null;
      setPicker(null);
    };
    let catalogRead: Promise<ModelsResponse> | undefined;
    const catalog = (refresh: boolean) => {
      if (!catalogRead || refresh) {
        const read = api.getModels(projectId, machineId);
        catalogRead = read;
        void read.catch(() => {
          if (catalogRead === read) catalogRead = undefined;
        });
      }
      return catalogRead;
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source === null || event.source !== iframe.contentWindow) return;
      const data = event.data as { type?: unknown; id?: unknown; op?: unknown; current?: unknown };
      if (typeof data?.id !== "string") return;
      if (data.type === OPEN_MODEL_SETTINGS_MESSAGE) {
        if (event.origin !== window.location.origin) return;
        if (!shown || machineId !== null) {
          answer(data.id, {
            error:
              machineId !== null
                ? S.workbenches.configureOnMachine
                : S.workbenches.openBeforeConfiguring,
          });
          return;
        }
        rememberProject(projectId);
        answer(data.id, { opened: true });
        void navigate("/models");
        return;
      }
      if (data.type !== CHAT_MODEL_MESSAGE) return;
      if (data.op === "thinking") {
        const id = data.id;
        // A page naming a model gets that model's levels; one naming none, the generic ladder.
        const model = modelRefOf(data.current);
        answer(id, { accepted: true });
        void Promise.all([
          api.getAgentConfig(projectId, agentId, machineId),
          api.getChatDefaults(projectId, machineId),
          model === null ? null : catalog(false),
        ]).then(
          ([agent, defaults, models]) => {
            const row = model ? models?.models.find((m) => sameModelRef(m, model)) : undefined;
            const levels = pickerLevels(row);
            const onOff = thinkingOnOffNames();
            // An on/off model names its two levels Off / On wherever the page shows a level.
            const names = isOnOffLadder(levels)
              ? { ...S.chat.thinkingLevelNames, [levels[0]!]: onOff.off, [levels[1]!]: onOff.on }
              : S.chat.thinkingLevelNames;
            answer(id, {
              thinking: {
                defaultLevel: appliedLevel(
                  row,
                  effectiveThinkingLevel(
                    agent.config.model?.thinkingLevel ?? "",
                    defaults.thinkingLevel,
                    row,
                  ),
                ),
                title: S.chat.thinkingLevel,
                names,
                ...(row?.thinking ? { appliesAs: row.thinking.appliesAs } : {}),
                options: offersThinkingChoice(levels)
                  ? levels.map((value) => ({
                      value,
                      label: isOnOffLadder(levels)
                        ? (pickerLevelLabel(names, onOff, levels, value) ?? value)
                        : S.chat.thinkingLevelMenuName(names[value] ?? value, value),
                    }))
                  : [],
              },
            });
          },
          (error: Error) => answer(id, { error: error.message }),
        );
        return;
      }
      const request: Request = {
        id: data.id,
        op: data.op === "choose" ? "choose" : "get",
        current: modelRefOf(data.current),
      };
      answer(request.id, { accepted: true });
      const failed = (error: Error) => answer(request.id, { error: error.message });
      if (request.op === "get") {
        void catalog(false).then((models) => {
          const ref = request.current ?? models.defaultModel;
          const row = ref ? models.models.find((model) => sameModelRef(model, ref)) : undefined;
          answer(request.id, { model: row ? choiceOf(row) : null });
        }, failed);
        return;
      }
      dismiss();
      open.current = request;
      void catalog(true).then(
        (models) => {
          if (open.current === request) setPicker({ catalog: models, request });
        },
        (error: Error) => {
          if (open.current !== request) return;
          open.current = null;
          failed(error);
        },
      );
    };
    window.addEventListener("message", onMessage);
    iframe.addEventListener("load", dismiss);
    return () => {
      window.removeEventListener("message", onMessage);
      iframe.removeEventListener("load", dismiss);
      dismiss();
    };
  }, [frame, agentId, projectId, machineId, answer, navigate, shown]);
  if (!picker) return null;
  const { catalog, request } = picker;
  const finish = (choice: Choice | null) => {
    open.current = null;
    setPicker(null);
    answer(request.id, { model: choice });
  };
  return (
    <ModelPickerModal
      open
      title={S.chat.chooseModel}
      projectId={projectId}
      value={request.current ?? catalog.defaultModel ?? null}
      models={catalog.models}
      {...(catalog.defaultModel ? { defaultModel: catalog.defaultModel } : {})}
      // A workbench waits for the answer with its own work open.
      stay
      onClose={() => finish(null)}
      onPick={(model) => finish(choiceOf(model))}
    />
  );
}
