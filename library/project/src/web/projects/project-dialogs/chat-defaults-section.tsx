import { useEffect, useId, useState, type ReactNode } from "react";
import type {
  ApprovalMode,
  ChatDefaultsDto,
  ModelRefDto,
  ModelsResponse,
} from "@prismshadow/penguin-server/api";
import {
  Alert,
  AlertDescription,
  Button,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  InfoPopover,
  Skeleton,
  Spinner,
} from "@prismshadow/penguin-kit";
import { toastSuccess, useFormDraft, useSaving } from "@prismshadow/penguin-ui";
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
  failureNode,
  ModelCatalogSelect,
  modelLabel,
  SELECTABLE_THINKING_LEVELS,
  sameModelRef,
} from "@prismshadow/penguin-web/internal";
import {
  clearDraftChatDefaults,
  clearDraftModelRef,
  dispatchChatDefaultsChanged,
  type ChatDefaultsChangedDetail,
  WorkspaceSelect,
} from "@prismshadow/penguin-web/internal-hub";
import { PROJECT_SETTINGS_SCOPE } from "./shared";
export const APPROVAL_MODES: readonly ApprovalMode[] = [
  "always-ask",
  "read-only",
  "allow-all",
  "deny-all",
];

export function ChatDefaultsSection({
  projectId,
  isOwner,
}: {
  projectId: string;
  isOwner: boolean;
}) {
  const { user } = useAuth();
  const { agents } = useProject();
  /** Saved block (null while loading); the draft uses "" for "not set". */
  const [saved, setSaved] = useState<ChatDefaultsDto | null>(null);
  const [models, setModels] = useState<ModelsResponse | null>(null);
  const [loadError, setLoadError] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);
  useSaving(busy, PROJECT_SETTINGS_SCOPE);
  // The selects are fields of this form (they save with it), and the default-model pick is a
  // paired reference seeded from the models response's defaultModel.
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

  useEffect(() => {
    let cancelled = false;
    // This server's Project config: the copy every machine the Project uses is synced from.
    api
      .getChatDefaults(projectId, null)
      .then((res) => {
        if (!cancelled) setSaved(res);
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setLoadError(failureNode(e, { what: "a Project's chat defaults could not be loaded" }));
        }
      });
    api
      .getModels(projectId, null)
      .then((res) => {
        if (!cancelled) setModels(res);
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setLoadError(failureNode(e, { what: "a Project's models could not be listed" }));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const stored = form.baseline;
  const blockDirty =
    saved !== null &&
    (agentId !== stored.agentId ||
      workspace.trim() !== stored.workspace ||
      approval !== stored.approval ||
      thinking !== stored.thinking);
  const modelDirty =
    models !== null && modelRef !== null && !sameModelRef(stored.modelRef, modelRef);

  /**
   * One Save persists both writes: the `[default_chat]` block (whole-block PUT — a field
   * left "not set" is simply omitted, which clears it) and, when changed, the default
   * model via the narrow route. Failures toast and keep the edits for retry.
   *
   * Each landed write also resets the saving user's new-conversation draft so new chats
   * pick the change up instead of being shadowed by the values a previous /chat/new visit
   * pinned into the cache: the corresponding cache fields are stripped (typed text and
   * staged skills always survive), and one same-tab event carries the fresh values to any
   * MOUNTED draft view — its component state still holds the old selections and its
   * debounced persist would silently write them right back over the stripped cache.
   */
  const save = async () => {
    if (busy || (!blockDirty && !modelDirty)) return;
    setBusy(true);
    // Collected per landed write, dispatched in `finally`: when the block PUT lands but the
    // model PUT throws, the block change still happened server-side and live views must
    // still reseed from it.
    let changed: ChatDefaultsChangedDetail | null = null;
    let landed = stored;
    try {
      if (blockDirty) {
        const body: ChatDefaultsDto = {
          ...(agentId ? { agentId } : {}),
          ...(workspace.trim() ? { workspace: workspace.trim() } : {}),
          ...(approval ? { approvalMode: approval as ApprovalMode } : {}),
          ...(thinking ? { thinkingLevel: thinking as ChatDefaultsDto["thinkingLevel"] } : {}),
        };
        const block = await api.putChatDefaults(projectId, body);
        setSaved(block);
        landed = chatDefaultsDraft(block, landed.modelRef);
        // Release the draft-cached Agent / Workspace / approval pins so the next
        // /chat/new seeds from the just-saved block. The model pin is deliberately NOT
        // touched here: it is the switch-becomes-default carry-over, released only below
        // when the default model itself changed.
        if (user) clearDraftChatDefaults(user.userId, projectId);
        changed = { projectId, defaults: block };
      }
      if (modelDirty && modelRef) {
        const res = await api.putDefaultModel(projectId, {
          provider: modelRef.provider,
          modelId: modelRef.modelId,
        });
        setModels((m) => (m ? { ...m, defaultModel: res.defaultModel } : m));
        landed = { ...landed, modelRef: res.defaultModel ?? null };
        // Same follow-through as the models page: drop the draft-cached model pin so open
        // drafts pick up the new default.
        if (user) clearDraftModelRef(user.userId, projectId);
        changed = { ...(changed ?? { projectId }), defaultModel: res.defaultModel };
      }
      // Both writes landed (the try didn't throw): what the server stored is the form now, and
      // a toast says so — the dialog stays open, so without one a successful save is silent.
      // `changed` is non-null whenever anything was actually written (the early-return above
      // guards the no-op case). A write that failed leaves the draft as typed.
      form.adopt(landed);
      if (changed) toastSuccess(S.common.saved);
    } catch (e) {
      toastApiError(e);
    } finally {
      if (changed) dispatchChatDefaultsChanged(changed);
      setBusy(false);
    }
  };

  /** Read-only display values (member view). */
  const agentText = saved?.agentId
    ? (() => {
        const a = agents.find((x) => x.agentId === saved.agentId);
        return a ? agentDisplayName(a) : saved.agentId;
      })()
    : S.project.chatDefaultsNotSet;
  const defaultModelInfo = models?.models.find((m) => sameModelRef(m, models.defaultModel));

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
  // Plain tier names, not the composer dropdown's annotated variant: a select shows the picked
  // option's own text on its closed trigger, so annotating the rows here would also put
  // "(xhigh)" on what is, once closed, a trigger.
  const thinkingOptions = [
    { value: "", label: S.project.chatDefaultsThinkingNotSet },
    ...SELECTABLE_THINKING_LEVELS.map((l) => ({
      value: l as string,
      label: S.chat.thinkingLevelNames[l] ?? l,
    })),
  ];

  /** The page's legend, with what the defaults are behind its "?". */
  const legend = (
    <FieldLegend className="flex items-center gap-1">
      {S.project.chatDefaultsTitle}
      <InfoPopover subject={S.project.chatDefaultsTitle}>{S.project.chatDefaultsHint}</InfoPopover>
    </FieldLegend>
  );

  if (loadError) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{loadError}</AlertDescription>
      </Alert>
    );
  }
  if (saved === null || models === null) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true" aria-label={S.common.loading}>
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-2/3" />
      </div>
    );
  }

  if (!isOwner) {
    // Member view: the effective defaults, read-only.
    return (
      <FieldSet>
        {legend}
        <DescriptionList>
          {(
            [
              [S.project.chatDefaultsAgent, agentText],
              [S.chat.workspace, saved.workspace ?? S.chat.workspaceAuto],
              [
                S.chat.approvalMode,
                saved.approvalMode
                  ? (S.chat.approvalModeNames[saved.approvalMode] ?? saved.approvalMode)
                  : S.project.chatDefaultsApprovalNotSet,
              ],
              [
                S.chat.thinkingLevel,
                saved.thinkingLevel
                  ? (S.chat.thinkingLevelNames[saved.thinkingLevel] ?? saved.thinkingLevel)
                  : S.project.chatDefaultsThinkingNotSet,
              ],
              [
                S.chat.model,
                defaultModelInfo ? modelLabel(defaultModelInfo) : S.project.chatDefaultsNotSet,
              ],
            ] as const
          ).map(([label, value]) => (
            <DescriptionListItem key={label}>
              <DescriptionListTerm>{label}</DescriptionListTerm>
              <DescriptionListDetails>{value}</DescriptionListDetails>
            </DescriptionListItem>
          ))}
        </DescriptionList>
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
        {legend}
        <FieldGroup>
          {/* Workspace and model are the chat draft's own pickers, so the defaults are set with
              the very controls a new chat shows. */}
          <Field>
            <FieldLabel htmlFor={`${ids}-agent`}>{S.project.chatDefaultsAgent}</FieldLabel>
            <ChoiceSelect
              id={`${ids}-agent`}
              aria-label={S.project.chatDefaultsAgent}
              className="w-full sm:w-72"
              value={agentId}
              options={agentOptions}
              onChange={(next) => form.patch({ agentId: next })}
            />
          </Field>
          <Field>
            <FieldLabel info={S.project.chatDefaultsModelHint}>{S.chat.model}</FieldLabel>
            {models.models.length > 0 ? (
              // The composer's model picker (provider logo + name, opening the model-picker
              // dialog); the default row carries the S.models.default marker.
              <div className="w-full sm:w-72">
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
          <Field>
            <FieldLabel>{S.chat.workspace}</FieldLabel>
            {/* The draft page's folder finder: browse server directories, go to a typed path, or
                start in a temporary workspace. That one would belong to the default Agent when
                one is set, so the finder can show where. */}
            <WorkspaceSelect
              projectId={projectId}
              workspace={workspace}
              onChange={(next) => form.patch({ workspace: next })}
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
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${ids}-thinking`}>{S.chat.thinkingLevel}</FieldLabel>
              <ChoiceSelect
                id={`${ids}-thinking`}
                aria-label={S.chat.thinkingLevel}
                className="w-full"
                value={thinking}
                options={thinkingOptions}
                onChange={(next) => form.patch({ thinking: next })}
              />
            </Field>
          </div>
        </FieldGroup>
      </FieldSet>
    </SettingsSection>
  );
}

export interface ChatDefaultsDraft {
  agentId: string;
  workspace: string;
  approval: string;
  thinking: string;
  modelRef: ModelRefDto | null;
}

export function chatDefaultsDraft(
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
