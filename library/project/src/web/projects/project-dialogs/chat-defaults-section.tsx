import { useId, useState, type ReactNode } from "react";
import type {
  ApprovalMode,
  ChatDefaultsDto,
  ModelRefDto,
  ModelInfo,
} from "@prismshadow/penguin-server/api";
import {
  Button,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldSet,
  Spinner,
  useFormDraft,
  useSaving,
  toast,
} from "@prismshadow/penguin-kit";
import {
  ChoiceSelect,
  SettingsSection,
} from "@prismshadow/penguin-library-setting/web/settings-kit";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  isConversationAgent,
  toastApiError,
  agentDisplayName,
  useProject,
  useAuth,
  ModelCatalogSelect,
  ModelName,
  modelLabel,
  appliedLevel,
  modelDefaultLevel,
  offersThinkingChoice,
  pickerLevels,
  sameModelRef,
  thinkingLevelName,
} from "@prismshadow/penguin-web/internal";
import {
  clearDraftChatDefaults,
  clearDraftModelRef,
  dispatchChatDefaultsChanged,
  type ChatDefaultsChangedDetail,
  WorkspaceSelect,
} from "@prismshadow/penguin-web/internal-hub";
import { PageLoading, PROJECT_SETTINGS_SCOPE, usePageRead } from "./shared";

const APPROVAL_MODES: readonly ApprovalMode[] = [
  "always-ask",
  "read-only",
  "allow-all",
  "deny-all",
];

/** The level a model shows: the stored one as it applies there, else the model's own default. */
function shownLevel(model: ModelInfo | undefined, stored: string): string {
  if (stored) return appliedLevel(model, stored);
  const levels = pickerLevels(model);
  return offersThinkingChoice(levels) ? modelDefaultLevel(model, levels) : "";
}

export function ChatDefaultsSection({
  projectId,
  isOwner,
}: {
  projectId: string;
  isOwner: boolean;
}) {
  const { user } = useAuth();
  const { agents } = useProject();
  // This server's Project config: the copy every machine the Project uses is synced from.
  const defaults = usePageRead(
    () => api.getChatDefaults(projectId, null),
    "a Project's chat defaults could not be loaded",
  );
  const catalog = usePageRead(
    () => api.getModels(projectId, null),
    "a Project's models could not be listed",
  );
  const saved = defaults.value;
  const models = catalog.value;
  const [busy, setBusy] = useState(false);
  useSaving(busy, PROJECT_SETTINGS_SCOPE);
  const form = useFormDraft(chatDefaultsDraft(saved, models?.defaultModel ?? null), {
    scope: PROJECT_SETTINGS_SCOPE,
    normalize: (d) => ({
      ...d,
      workspace: d.workspace.trim(),
      modelRef:
        d.modelRef === null ? null : { provider: d.modelRef.provider, modelId: d.modelRef.modelId },
    }),
  });
  const { agentId, workspace, approval, thinking, modelRef } = form.draft;
  const ids = useId();

  const stored = form.baseline;
  const draftModel = models?.models.find((m) => sameModelRef(m, modelRef));
  const thinkingLevels = pickerLevels(draftModel);
  // The field shows what applies on the model picked here, and Save stores that: a level shown but
  // not stored yet leaves Save open. A model with nothing to choose keeps what is stored.
  const shownThinking = offersThinkingChoice(thinkingLevels)
    ? shownLevel(draftModel, thinking)
    : thinking;
  // An approval mode the file misspells shows as what stands in for it, and is shown, not stored:
  // Save is open to write the one meant, "Always ask" included.
  const unreadApproval = saved?.approvalModeUnread;
  const unknownKeys = saved?.unknownKeys;
  const blockDirty =
    saved !== null &&
    (unreadApproval !== undefined ||
      unknownKeys !== undefined ||
      agentId !== stored.agentId ||
      workspace.trim() !== stored.workspace ||
      approval !== stored.approval ||
      shownThinking !== stored.thinking);
  const modelDirty =
    models !== null && modelRef !== null && !sameModelRef(stored.modelRef, modelRef);

  /**
   * One Save, two writes: the whole block (a field left "not set" is left out, which clears it), then
   * the default model. After each that lands, the person's own new-chat draft forgets what it had
   * pinned, and an open one is told: it would write its old choice back.
   */
  const save = async () => {
    if (busy || (!blockDirty && !modelDirty)) return;
    setBusy(true);
    // Told in `finally`: when the second write fails, the first has still happened.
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
        defaults.setValue(block);
        landed = chatDefaultsDraft(block, landed.modelRef);
        // Not the draft's model: that one goes only with a new default model, below.
        if (user) clearDraftChatDefaults(user.userId, projectId);
        changed = { projectId, defaults: block };
      }
      if (modelDirty && modelRef) {
        const res = await api.putDefaultModel(projectId, {
          provider: modelRef.provider,
          modelId: modelRef.modelId,
        });
        catalog.setValue((m) => m && { ...m, defaultModel: res.defaultModel });
        landed = { ...landed, modelRef: res.defaultModel ?? null };
        if (user) clearDraftModelRef(user.userId, projectId);
        changed = { ...(changed ?? { projectId }), defaultModel: res.defaultModel };
      }
      form.adopt(landed);
      toast.success(S.common.saved);
    } catch (e) {
      toastApiError(e);
    } finally {
      if (changed) dispatchChatDefaultsChanged(changed);
      setBusy(false);
    }
  };

  const agentOptions = [
    { value: "", label: S.project.chatDefaultsNotSet },
    ...agents
      .filter(isConversationAgent)
      .map((a) => ({ value: a.agentId, label: agentDisplayName(a) })),
  ];
  const approvalOptions = [
    { value: "", label: S.project.chatDefaultsApprovalNotSet },
    ...APPROVAL_MODES.map((m) => ({ value: m, label: S.chat.approvalModeNames[m] ?? m })),
  ];
  const thinkingOptions = thinkingLevels.map((l) => ({
    value: l,
    label: thinkingLevelName(draftModel, l),
  }));

  if (saved === null || models === null || defaults.error || catalog.error) {
    return (
      <PageLoading
        error={defaults.error || catalog.error}
        className="gap-4"
        rows={["h-5 w-40", "h-14 w-full", "h-14 w-full", "h-14 w-2/3"]}
      />
    );
  }

  if (!isOwner) {
    const agent = agents.find((a) => a.agentId === saved.agentId);
    const model = models.models.find((m) => sameModelRef(m, models.defaultModel));
    const level = shownLevel(model, saved.thinkingLevel ?? "");
    const facts: [string, ReactNode][] = [
      [
        S.project.chatDefaultsAgent,
        agent ? agentDisplayName(agent) : saved.agentId || S.project.chatDefaultsNotSet,
      ],
      [S.chat.workspace, saved.workspace ?? S.chat.workspaceAuto],
      [
        S.chat.approvalMode,
        saved.approvalMode
          ? (S.chat.approvalModeNames[saved.approvalMode] ?? saved.approvalMode)
          : S.project.chatDefaultsApprovalNotSet,
      ],
      [
        S.chat.thinkingLevel,
        level ? thinkingLevelName(model, level) : S.project.chatDefaultsThinkingNotSet,
      ],
      [
        S.chat.model,
        model ? (
          <ModelName provider={model.provider} modelId={model.modelId} name={modelLabel(model)} />
        ) : (
          S.project.chatDefaultsNotSet
        ),
      ],
    ];
    return (
      <FieldSet>
        <DescriptionList>
          {facts.map(([label, value]) => (
            <DescriptionListItem key={label}>
              <DescriptionListTerm>{label}</DescriptionListTerm>
              <DescriptionListDetails>{value}</DescriptionListDetails>
            </DescriptionListItem>
          ))}
        </DescriptionList>
        {unreadApproval !== undefined && (
          <FieldDescription>
            {S.project.chatDefaultsApprovalUnread(unreadApproval)}
          </FieldDescription>
        )}
        {unknownKeys !== undefined && (
          <FieldDescription>{S.project.configUnknownKeys(unknownKeys)}</FieldDescription>
        )}
      </FieldSet>
    );
  }

  return (
    <SettingsSection
      actions={
        <Button
          size="sm"
          disabled={busy || (!blockDirty && !modelDirty)}
          onClick={() => void save()}
        >
          {busy && <Spinner />}
          {S.common.save}
        </Button>
      }
    >
      <FieldSet>
        <FieldGroup>
          {/* Workspace and model are set with the very pickers a new chat shows. */}
          <div className="grid grid-cols-1 gap-x-4 gap-y-6 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor={`${ids}-agent`}>{S.project.chatDefaultsAgent}</FieldLabel>
              <ChoiceSelect
                id={`${ids}-agent`}
                aria-label={S.project.chatDefaultsAgent}
                className="w-full"
                value={agentId}
                options={agentOptions}
                onChange={(next) => form.patch({ agentId: next })}
                disabled={busy}
              />
            </Field>
            <Field>
              <FieldLabel info={S.project.chatDefaultsModelHint}>{S.chat.model}</FieldLabel>
              {models.models.length > 0 ? (
                <div className="w-full min-w-0">
                  <ModelCatalogSelect
                    models={models.models}
                    value={modelRef}
                    defaultModel={models.defaultModel}
                    onChange={(next) => form.patch({ modelRef: next })}
                    disabled={busy}
                    variant="form"
                  />
                </div>
              ) : (
                <FieldDescription>{S.models.empty}</FieldDescription>
              )}
            </Field>
          </div>
          <Field>
            <FieldLabel>{S.chat.workspace}</FieldLabel>
            <WorkspaceSelect
              projectId={projectId}
              workspace={workspace}
              onChange={(next) => form.patch({ workspace: next })}
              disabled={busy}
              {...(agentId ? { agentId } : {})}
              variant="form"
            />
          </Field>
          <div className="grid grid-cols-1 gap-x-4 gap-y-6 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor={`${ids}-approval`}>{S.chat.approvalMode}</FieldLabel>
              <ChoiceSelect
                id={`${ids}-approval`}
                aria-label={S.chat.approvalMode}
                className="w-full"
                value={approval}
                options={approvalOptions}
                onChange={(next) => form.patch({ approval: next })}
                disabled={busy}
                {...(unreadApproval !== undefined && {
                  "aria-describedby": `${ids}-approval-unread`,
                })}
              />
              {unreadApproval !== undefined && (
                <FieldDescription id={`${ids}-approval-unread`}>
                  {S.project.chatDefaultsApprovalUnread(unreadApproval)}
                </FieldDescription>
              )}
            </Field>
            {offersThinkingChoice(thinkingLevels) && (
              <Field>
                <FieldLabel htmlFor={`${ids}-thinking`}>{S.chat.thinkingLevel}</FieldLabel>
                <ChoiceSelect
                  id={`${ids}-thinking`}
                  aria-label={S.chat.thinkingLevel}
                  className="w-full"
                  value={shownThinking}
                  options={thinkingOptions}
                  onChange={(next) => form.patch({ thinking: next })}
                  disabled={busy}
                />
              </Field>
            )}
          </div>
          {unknownKeys !== undefined && (
            <FieldDescription>{S.project.configUnknownKeys(unknownKeys)}</FieldDescription>
          )}
        </FieldGroup>
      </FieldSet>
    </SettingsSection>
  );
}

/** "" is "not set". */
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
