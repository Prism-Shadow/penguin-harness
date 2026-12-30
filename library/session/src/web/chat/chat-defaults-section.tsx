import { useEffect, useState, type ReactNode } from "react";
import type {
  ApprovalMode,
  ChatDefaultsDto,
  ModelRefDto,
  ModelsResponse,
} from "@prismshadow/penguin-server/api";
import {
  ICONS,
  Button,
  FieldHint,
  FieldLabel,
  InfoPopover,
  Select,
  toastSuccess,
  useFormDraft,
  useSaving,
  Waiting,
} from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  isConversationAgent,
  toastApiError,
  agentDisplayName,
  useProject,
  useAuth,
  failureNode,
  ModelCatalogSelect,
  modelLabel,
  appliedLevel,
  modelDefaultLevel,
  offersThinkingChoice,
  pickerLevelLabel,
  pickerLevels,
  sameModelRef,
  thinkingOnOffNames,
} from "@prismshadow/penguin-web/internal";
import {
  dispatchChatDefaultsChanged,
  type ChatDefaultsChangedDetail,
  WorkspaceSelect,
} from "@prismshadow/penguin-web/internal-hub";
import { APPROVAL_MODES } from "./approval-mode";

export const chatSettings = {
  label: () => S.project.settingsTabDefaults,
  icon: ICONS.sliders,
  Section: ChatDefaultsSection,
};

function ChatDefaultsSection({
  projectId, isOwner, scope,
}: { projectId: string; isOwner: boolean; scope: string }) {
  const { user } = useAuth();
  const { agents } = useProject();
  /** Saved block (null while loading); the draft uses "" for "not set". */
  const [saved, setSaved] = useState<ChatDefaultsDto | null>(null);
  const [models, setModels] = useState<ModelsResponse | null>(null);
  const [loadError, setLoadError] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);
  useSaving(busy, scope);
  // The selects are fields of this form (they save with it), and the default-model pick is a
  // paired reference seeded from the models response's defaultModel.
  const form = useFormDraft(chatDefaultsDraft(saved, models?.defaultModel ?? null), {
    scope,
    normalize: (d) => ({
      ...d,
      workspace: d.workspace.trim(),
      modelRef:
        d.modelRef === null ? null : { provider: d.modelRef.provider, modelId: d.modelRef.modelId },
    }),
  });
  const { agentId, workspace, approval, thinking, modelRef } = form.draft;

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.getChatDefaults(projectId, null), api.getModels(projectId, null)])
      .then(([defaults, catalog]) => {
        if (cancelled) return;
        setSaved(defaults);
        setModels(catalog);
      })
      .catch((e: unknown) => {
        if (!cancelled) setLoadError(failureNode(e, { what: "chat settings could not be loaded" }));
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const stored = form.baseline;
  // The thinking default is listed by the default model the form names: that model's levels.
  const draftModelInfo = models?.models.find((m) => sameModelRef(m, modelRef));
  const thinkingLevels = pickerLevels(draftModelInfo);
  // What the field shows, and what Save stores: there is no "not set". A stored level as it
  // applies on the model the form names (so changing the model converts it), else the model's
  // own default. Shown is not stored — only Save writes, which is why a level shown but not yet
  // stored leaves Save enabled. A model with nothing to choose keeps whatever is stored.
  const shownThinking = offersThinkingChoice(thinkingLevels)
    ? thinking
      ? appliedLevel(draftModelInfo, thinking)
      : modelDefaultLevel(draftModelInfo, thinkingLevels)
    : thinking;
  // An approval mode the file misspells shows as what stands in for it, and is shown, not stored:
  // Save is open to write the one meant, "Always ask" included.
  const unreadApproval = saved?.approvalModeUnread;
  const blockDirty =
    saved !== null &&
    (unreadApproval !== undefined ||
      agentId !== stored.agentId ||
      workspace.trim() !== stored.workspace ||
      approval !== stored.approval ||
      shownThinking !== stored.thinking);
  const modelDirty =
    models !== null && modelRef !== null && !sameModelRef(stored.modelRef, modelRef);

  const save = async () => {
    if (busy || (!blockDirty && !modelDirty)) return;
    setBusy(true);
    // Publish a saved block even when the following model write fails.
    let changed: ChatDefaultsChangedDetail | null = null;
    let landed = stored;
    try {
      if (blockDirty) {
        const body: ChatDefaultsDto = {
          ...(agentId ? { agentId } : {}),
          ...(workspace.trim() ? { workspace: workspace.trim() } : {}),
          ...(approval ? { approvalMode: approval as ApprovalMode } : {}),
          ...(shownThinking
            ? { thinkingLevel: shownThinking as ChatDefaultsDto["thinkingLevel"] }
            : {}),
        };
        const block = await api.putChatDefaults(projectId, body);
        setSaved(block);
        landed = chatDefaultsDraft(block, landed.modelRef);
        changed = { projectId, defaults: block };
      }
      if (modelDirty && modelRef) {
        const res = await api.putDefaultModel(projectId, modelRef);
        setModels((m) => (m ? { ...m, defaultModel: res.defaultModel } : m));
        landed = { ...landed, modelRef: res.defaultModel ?? null };
        changed = { ...(changed ?? { projectId }), defaultModel: res.defaultModel };
      }
      form.adopt(landed);
      if (changed) toastSuccess(S.common.saved);
    } catch (e) {
      toastApiError(e);
    } finally {
      if (changed) dispatchChatDefaultsChanged(changed, user?.userId);
      setBusy(false);
    }
  };

  const agent = agents.find((a) => a.agentId === agentId);
  const onOff = thinkingOnOffNames();
  const levelName = (level: string) =>
    pickerLevelLabel(S.chat.thinkingLevelNames, onOff, thinkingLevels, level) ?? level;

  return (
    <div>
      <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-gray-500">
        {S.project.chatDefaultsTitle}
        <InfoPopover label={S.project.chatDefaultsTitle}>{S.project.chatDefaultsHint}</InfoPopover>
      </p>
      {loadError ? (
        <p className="text-xs text-red-600 dark:text-red-400">{loadError}</p>
      ) : saved === null || models === null ? (
        <Waiting rows={3} />
      ) : isOwner ? (
        <>
          {/* Compact responsive grid: label + control stacked per cell, two columns from sm
              up; the workspace picker spans the full row for path width. Workspace and model
              are the chat draft's own pickers, not plain form controls. */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label={S.project.chatDefaultsAgent}
              size="sm"
              value={agentId}
              onChange={(e) => form.patch({ agentId: e.target.value })}
            >
              <option value="">{S.project.chatDefaultsNotSet}</option>
              {agents.filter(isConversationAgent).map((a) => (
                <option key={a.agentId} value={a.agentId}>
                  {agentDisplayName(a)}
                </option>
              ))}
            </Select>
            <Select
              label={S.chat.approvalMode}
              size="sm"
              value={approval}
              onChange={(e) => form.patch({ approval: e.target.value })}
              {...(unreadApproval !== undefined
                ? { hint: S.project.chatDefaultsApprovalUnread(unreadApproval) }
                : {})}
            >
              <option value="">{S.project.chatDefaultsApprovalNotSet}</option>
              {APPROVAL_MODES.map((m) => (
                <option key={m} value={m}>
                  {S.chat.approvalModeNames[m] ?? m}
                </option>
              ))}
            </Select>
            {/* Plain tier names, not the composer dropdown's annotated variant: a Select
                shows the picked option's own text on its closed trigger, so
                annotating the rows here would also put "(xhigh)" on what is, once closed,
                a trigger. Matches the approval-mode select directly above, whose options
                are plain localized names too. */}
            {offersThinkingChoice(thinkingLevels) && (
              <Select
                label={S.chat.thinkingLevel}
                size="sm"
                value={shownThinking}
                onChange={(e) => form.patch({ thinking: e.target.value })}
              >
                {thinkingLevels.map((l) => (
                  <option key={l} value={l}>
                    {levelName(l)}
                  </option>
                ))}
              </Select>
            )}
            <div>
              <span className="mb-1 flex items-center gap-1">
                <FieldLabel block={false}>{S.chat.model}</FieldLabel>
                <InfoPopover label={S.chat.model}>{S.project.chatDefaultsModelHint}</InfoPopover>
              </span>
              {models.models.length > 0 ? (
                <ModelCatalogSelect
                    models={models.models}
                    value={modelRef}
                    defaultModel={models.defaultModel}
                    onChange={(next) => form.patch({ modelRef: next })}
                    disabled={busy}
                    variant="form"
                  />
              ) : (
                <p className="text-xs text-gray-400">{S.models.empty}</p>
              )}
            </div>
            <div className="sm:col-span-2">
              <FieldLabel>{S.chat.workspace}</FieldLabel>
              {/* The draft page's folder finder: browse server directories, go to a typed
                  path, or start in a temporary workspace. That one would belong to the
                  default Agent when one is set, so the finder can show where. */}
              <WorkspaceSelect
                projectId={projectId}
                workspace={workspace}
                onChange={(next) => form.patch({ workspace: next })}
                {...(agentId ? { agentId } : {})}
                variant="form"
              />
            </div>
          </div>
          <div className="mt-3 flex justify-end">
            <Button
              size="sm"
              disabled={busy || (!blockDirty && !modelDirty)}
              onClick={() => void save()}
            >
              {S.common.save}
            </Button>
          </div>
        </>
      ) : (
        // Member view: the effective defaults, read-only (same fields, plain text).
        <div className="space-y-1 text-sm">
          {(
            [
              [S.project.chatDefaultsAgent, agent ? agentDisplayName(agent) : agentId || S.project.chatDefaultsNotSet],
              [S.chat.workspace, saved.workspace ?? S.chat.workspaceAuto],
              [
                S.chat.approvalMode,
                saved.approvalMode
                  ? (S.chat.approvalModeNames[saved.approvalMode] ?? saved.approvalMode)
                  : S.project.chatDefaultsApprovalNotSet,
              ],
              [
                S.chat.thinkingLevel,
                shownThinking
                  ? levelName(shownThinking)
                  : S.project.chatDefaultsThinkingNotSet,
              ],
              [
                S.chat.model,
                draftModelInfo ? modelLabel(draftModelInfo) : S.project.chatDefaultsNotSet,
              ],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="flex items-baseline gap-2">
              <span className="w-24 shrink-0 text-xs text-gray-500">{label}</span>
              <span className="min-w-0 flex-1 break-all">{value}</span>
            </div>
          ))}
          {unreadApproval !== undefined && (
            <FieldHint>{S.project.chatDefaultsApprovalUnread(unreadApproval)}</FieldHint>
          )}
        </div>
      )}
    </div>
  );
}

interface ChatDefaultsDraft {
  agentId: string;
  workspace: string;
  approval: string;
  thinking: string;
  modelRef: ModelRefDto | null;
}

function chatDefaultsDraft(
  saved: ChatDefaultsDto | null,
  modelRef: ModelRefDto | null,
): ChatDefaultsDraft {
  return {
    agentId: saved?.agentId ?? "",
    workspace: saved?.workspace ?? "",
    approval: saved?.approvalMode ?? "",
    thinking: saved?.thinkingLevel ?? "",
    modelRef,
  };
}
