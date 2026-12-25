/**
 * The Project's Default model settings dialog, wired to the server: a kit Dialog whose body is the
 * kit's InsetGroups, one per group, each default an Item (its name and hint, then its picker).
 *
 * - **Chat**: the default chat model (`PUT /models/default`), a picker over the chat models.
 * - **Multimodal**: text generation, image generation, image understanding, video generation,
 *   speech recognition and speech synthesis. Image understanding is the Project's vision model
 *   (written with the whole table, its only write path); the rest are the multimodal tools
 *   plugin's bindings (`PATCH /models/tool-bindings`).
 * - **Tools**, quieter: every other binding the enabled plugins declare — the plugin's web search
 *   and page reading, and any binding another plugin adds — so a new binding gets a row here
 *   unchanged.
 *
 * Each picker lists only the models that can serve its row, and commits its pick at once (so the
 * foot holds one button, which closes the dialog); a row nothing can serve says only that, and one
 * notice over all rows says what it needs, with the way to the Models page. A member sees the same
 * rows, read-only. What the defaults are is behind a "?" beside the title; a sentence under it says
 * why the dialog opened on its own, when it did.
 *
 * The rows come from one builder, `useDefaultModelRows`: the dialog and the Models page's own pane
 * lay out all three groups alike, and Project settings › Multimodal models shows the multimodal and
 * tool groups, so the lists cannot differ in order, names or candidates.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { ModelInfo, ModelRefDto, ModelsResponse } from "@prismshadow/penguin-server/api";
import {
  Alert,
  AlertAction,
  AlertDescription,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
  InfoPopover,
  InsetGroup,
  InsetGroupContent,
  InsetGroupDescription,
  InsetGroupLabel,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
  Skeleton,
} from "@prismshadow/penguin-kit";
import { toastError } from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import {
  MULTIMODAL_TOOLS_PACKAGE,
  type ToolBinding,
  apiErrorText,
  notifyModelsChanged,
  sameModelRef,
  S,
  useLocale,
  useToolBindings,
  ModelCatalogSelect,
  modelLabel,
} from "@prismshadow/penguin-web/internal";
import {
  clearDraftModelRef,
  dispatchChatDefaultsChanged,
} from "@prismshadow/penguin-web/internal-hub";
import { putVisionModel } from "./vision-model";

/** Image understanding's row: the vision model. No binding key has a colon, so none collides. */
export const VISION_ROW = ":vision";

/** Text generation's row: with nothing bound it follows the default chat model. */
const TEXT_ROW = "t2t";

/**
 * The multimodal rows, in the dialog's order: the multimodal tools plugin's bindings and the
 * vision model. Its web search and page reading are tools, not multimodal, and go to the quieter
 * group with every other plugin's bindings.
 */
export const MULTIMODAL_ROWS = ["t2t", "t2i", VISION_ROW, "t2v", "s2t", "t2s"] as const;

/** Whether a binding is one of the multimodal rows (else it is a tool row). */
export function isMultimodalBinding(binding: ToolBinding): boolean {
  return (
    binding.package === MULTIMODAL_TOOLS_PACKAGE &&
    (MULTIMODAL_ROWS as readonly string[]).includes(binding.key)
  );
}

/** Whether a model can read images for another: the vision model's candidates. */
export function servesVision(model: Pick<ModelInfo, "vision" | "chatEligible">): boolean {
  return model.vision !== false && model.chatEligible !== false;
}

/** One binding a model can serve: its key, its name, and whether the model is bound to it. */
export interface UsageTarget {
  key: string;
  title: string;
  current: boolean;
}

/**
 * The bindings a model can serve, in the dialog's order — the multimodal rows first, then every
 * tool binding (web search, page reading, any plugin's) — each marked when the model is bound to
 * it: what a tool model's "Use model" binds, what its confirmation names, and what its In use tag
 * lists. Image understanding is not among them: the vision model has its own Proxy vision tag.
 */
export function usageTargets(
  model: ModelRefDto,
  bindings: readonly ToolBinding[] | null | undefined,
  locale: "zh" | "en",
): UsageTarget[] {
  const all = bindings ?? [];
  const ordered = [
    ...MULTIMODAL_ROWS.flatMap((key) => all.filter((b) => b.key === key && isMultimodalBinding(b))),
    ...all.filter((b) => !isMultimodalBinding(b)),
  ];
  return ordered
    .filter((b) => b.candidates.some((c) => sameModelRef(c, model)))
    .map((b) => ({ key: b.key, title: b.title[locale], current: sameModelRef(b.model, model) }));
}

/** One default: its name and its picker, or the empty state when nothing can serve it. */
export interface DefaultModelRow {
  key: string;
  title: string;
  /** A line under the title: what doesn't work while nothing is chosen, or what it is used for. */
  hint?: string;
  /** The picker. Absent: nothing can serve the row, which says so in its place. */
  control?: ReactNode;
}

/** A run of rows under one legend. */
export interface DefaultModelSection {
  key: string;
  title?: string;
  rows: readonly DefaultModelRow[];
}

/**
 * Each section as an InsetGroup, a row for each default; a section with no rows is left out. A row
 * nothing can serve says so in its picker's place, and one notice over them says what it needs.
 * Where nothing can serve any of them, that is said once in place of the rows.
 */
function DefaultModelSections({
  sections,
  onOpenModels,
}: {
  sections: readonly DefaultModelSection[];
  /** The way to the Models page. Absent there. */
  onOpenModels?: (() => void) | undefined;
}) {
  const rows = sections.flatMap((section) => section.rows);
  if (rows.length > 0 && rows.every((row) => row.control === undefined)) {
    return (
      <InsetGroup>
        <InsetGroupContent>
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{S.defaultModels.nothing}</EmptyTitle>
            </EmptyHeader>
            {onOpenModels && (
              <EmptyContent>
                <Button size="sm" variant="outline" onClick={onOpenModels}>
                  {S.defaultModels.missingAction}
                </Button>
              </EmptyContent>
            )}
          </Empty>
        </InsetGroupContent>
      </InsetGroup>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <MissingModels sections={sections} onOpenModels={onOpenModels} />
      {sections
        .filter((section) => section.rows.length > 0)
        .map((section) => (
          <InsetGroup key={section.key} data-default-section={section.key}>
            {section.title !== undefined && <InsetGroupLabel>{section.title}</InsetGroupLabel>}
            <InsetGroupContent>
              {section.rows.map((row) => (
                <Item key={row.key} data-default-row={row.key}>
                  <ItemContent>
                    <ItemTitle>{row.title}</ItemTitle>
                    {row.hint !== undefined && <ItemDescription>{row.hint}</ItemDescription>}
                  </ItemContent>
                  <ItemActions>
                    {row.control !== undefined ? (
                      <div className="w-64 max-w-full">{row.control}</div>
                    ) : (
                      <span className="text-sm text-muted-foreground">{S.defaultModels.none}</span>
                    )}
                  </ItemActions>
                </Item>
              ))}
            </InsetGroupContent>
          </InsetGroup>
        ))}
    </div>
  );
}

/**
 * What a row without a model needs, said once over all of them, with the way to the Models page.
 * Nothing while every row has a picker.
 */
export function MissingModels({
  sections,
  onOpenModels,
}: {
  sections: readonly DefaultModelSection[];
  /** Absent where the reader is on the Models page already. */
  onOpenModels?: (() => void) | undefined;
}) {
  if (sections.every((s) => s.rows.every((row) => row.control !== undefined))) return null;
  return (
    <Alert>
      <AlertDescription>{S.defaultModels.missing}</AlertDescription>
      {onOpenModels && (
        <AlertAction>
          <Button size="sm" variant="outline" onClick={onOpenModels}>
            {S.defaultModels.missingAction}
          </Button>
        </AlertAction>
      )}
    </Alert>
  );
}

const refKey = (model: ModelRefDto) => JSON.stringify([model.provider, model.modelId]);

/** The rows of the Project's default models, by group. */
export interface DefaultModelGroups {
  chat: DefaultModelSection;
  multimodal: DefaultModelSection;
  /** Web search, page reading and other plugins' bindings. */
  tools: DefaultModelSection;
}

/**
 * The Project's default models as rows, read from the server while `active`: the chat default,
 * the multimodal defaults and the tool defaults, each a section of `DefaultModelSections`. Null
 * sections until the table is read; the tool rows join once the bindings are.
 */
export function useDefaultModelRows({
  projectId,
  userId,
  owner,
  active,
  onOpenModels,
  held,
}: {
  projectId: string;
  /** Whose new-chat draft pin a chat default releases; null leaves drafts alone. */
  userId: string | null;
  owner: boolean;
  active: boolean;
  /** Where a row nothing can serve sends the reader: the Models page. Absent there. */
  onOpenModels?: (() => void) | undefined;
  /** The table of a page that has it already: the rows read none of their own, and give it back. */
  held?: { table: ModelsResponse | null; onTable: (next: ModelsResponse) => void } | undefined;
}) {
  const { locale } = useLocale();
  const tools = useToolBindings(active ? projectId : null, null, {
    refreshKey: held?.table?.models,
  });
  const [read, setTable] = useState<ModelsResponse | null>(null);
  const table = held ? held.table : read;
  const reads = active && held === undefined;
  const [tableError, setTableError] = useState("");
  const [writing, setWriting] = useState(false);
  const load = useCallback(() => {
    setTableError("");
    api.getModels(projectId, null).then(setTable, (e: unknown) => setTableError(apiErrorText(e)));
  }, [projectId]);
  useEffect(() => {
    if (reads) load();
  }, [reads, load]);

  const busy = writing || tools.busy || !owner;
  const adopt = (next: ModelsResponse) => {
    if (held) {
      held.onTable(next);
      return;
    }
    setTable(next);
    notifyModelsChanged(projectId);
  };
  const chooseChat = async (model: ModelRefDto) => {
    if (!table || sameModelRef(model, table.defaultModel)) return;
    setWriting(true);
    try {
      const res = await api.putDefaultModel(projectId, model);
      if (userId) clearDraftModelRef(userId, projectId);
      dispatchChatDefaultsChanged({
        projectId,
        ...(res.defaultModel ? { defaultModel: res.defaultModel } : {}),
      });
      adopt({ ...table, defaultModel: res.defaultModel });
    } catch (e) {
      toastError(apiErrorText(e));
    } finally {
      setWriting(false);
    }
  };
  const chooseVision = async (model: ModelRefDto) => {
    if (!table || sameModelRef(model, table.visionModel)) return;
    setWriting(true);
    try {
      adopt(await putVisionModel(projectId, model));
    } catch (e) {
      toastError(apiErrorText(e));
    } finally {
      setWriting(false);
    }
  };

  const models = table?.models ?? [];
  const byKey = new Map(models.map((m) => [refKey(m), m]));
  const pickerRow = (
    key: string,
    title: string,
    choices: ModelInfo[],
    value: ModelRefDto | undefined,
    onPick: (model: ModelRefDto) => void,
    options: {
      hint?: string;
      purpose?: "chat" | "tool";
      onClear?: () => void;
      /** What the picker reads while nothing is chosen (the default: 「未指定」). */
      emptyLabel?: string;
      emptyModel?: ModelInfo;
      clearLabel?: string;
      /** Something serves the row while nothing is chosen: the picker shows even with no candidate. */
      covered?: boolean;
    } = {},
  ): DefaultModelRow => ({
    key,
    title,
    ...(options.hint !== undefined ? { hint: options.hint } : {}),
    ...(choices.length === 0 && value === undefined && options.covered !== true
      ? {}
      : {
          control: (
            <ModelCatalogSelect
              variant="form"
              purpose={options.purpose ?? "tool"}
              title={title}
              models={choices}
              value={value ?? null}
              emptyLabel={options.emptyLabel ?? S.defaultModels.choose}
              {...(options.emptyModel !== undefined ? { emptyModel: options.emptyModel } : {})}
              disabled={busy}
              onChange={onPick}
              {...(onOpenModels ? { onOpenModels } : {})}
              {...(options.onClear && owner ? { onClear: options.onClear } : {})}
              {...(options.clearLabel !== undefined ? { clearLabel: options.clearLabel } : {})}
            />
          ),
        }),
  });

  // Text generation with nothing bound runs on the default chat model (the plugin's fallback),
  // which its row names; clearing a bound model goes back to following it.
  const defaultChat = table?.defaultModel
    ? models.find((m) => sameModelRef(m, table.defaultModel))
    : undefined;
  const bindingRow = (binding: ToolBinding): DefaultModelRow => {
    const follows = binding.key === TEXT_ROW && isMultimodalBinding(binding);
    const without =
      S.defaultModels.without[binding.key] ?? S.defaultModels.withoutTool(binding.title[locale]);
    return pickerRow(
      binding.key,
      binding.title[locale],
      binding.candidates.flatMap((ref) => byKey.get(refKey(ref)) ?? []),
      binding.model,
      (model) => {
        if (!sameModelRef(model, binding.model)) void tools.bind(binding.key, model);
      },
      {
        ...(binding.model
          ? {}
          : { hint: follows && defaultChat ? S.defaultModels.followsDefault : without }),
        ...(binding.model ? { onClear: () => void tools.bind(binding.key, null) } : {}),
        ...(follows && defaultChat
          ? {
              emptyLabel: modelLabel(defaultChat),
              emptyModel: defaultChat,
              clearLabel: S.defaultModels.followDefault,
              covered: true,
            }
          : {}),
      },
    );
  };

  const bindings = tools.bindings ?? [];
  const multimodal: DefaultModelRow[] = MULTIMODAL_ROWS.flatMap((key): DefaultModelRow[] => {
    if (key === VISION_ROW) {
      return [
        pickerRow(
          VISION_ROW,
          S.voice.imageUnderstanding,
          models.filter(servesVision),
          table?.visionModel,
          (model) => void chooseVision(model),
          {
            purpose: "chat",
            ...(table?.visionModel ? {} : { hint: S.defaultModels.without.vision! }),
          },
        ),
      ];
    }
    const binding = bindings.find((b) => b.key === key && isMultimodalBinding(b));
    return binding ? [bindingRow(binding)] : [];
  });
  const sections: DefaultModelGroups | null = table
    ? {
        chat: {
          key: "chat",
          title: S.defaultModels.chat,
          rows: [
            pickerRow(
              "chat",
              S.defaultModels.chatModel,
              models.filter((m) => m.chatEligible !== false),
              table.defaultModel,
              (model) => void chooseChat(model),
              { hint: S.defaultModels.chatHint, purpose: "chat" },
            ),
          ],
        },
        multimodal: { key: "multimodal", title: S.defaultModels.multimodal, rows: multimodal },
        tools: {
          key: "tools",
          title: S.defaultModels.tools,
          rows: bindings.filter((b) => !isMultimodalBinding(b)).map(bindingRow),
        },
      }
    : null;
  return {
    table,
    /** The bindings the enabled plugins declare; null until read. */
    bindings: tools.bindings,
    tableError,
    toolsError: tools.error,
    /** A write is in flight. */
    saving: writing || tools.busy,
    reload: () => {
      tools.reload();
      if (reads) load();
    },
    sections,
  };
}

/** Every default on the Models page, beside its list. Each choice is written as it is made. */
export function DefaultModelsPane({
  projectId,
  userId,
  owner,
  table,
  onTable,
}: {
  projectId: string;
  userId: string | null;
  owner: boolean;
  /** The page's own table, and where it goes when a choice here changed it. */
  table: ModelsResponse | null;
  onTable: (next: ModelsResponse) => void;
}) {
  const { sections, tableError, toolsError, reload } = useDefaultModelRows({
    projectId,
    userId,
    owner,
    active: true,
    held: { table, onTable },
  });
  const failed = tableError || toolsError;
  return (
    <section className="flex flex-col gap-4">
      {!owner && <InsetGroupDescription>{S.defaultModels.paneHintMember}</InsetGroupDescription>}
      {failed && (
        <Alert variant="destructive">
          <AlertDescription>{failed}</AlertDescription>
          <AlertAction>
            <Button size="sm" variant="outline" onClick={reload}>
              {S.common.retry}
            </Button>
          </AlertAction>
        </Alert>
      )}
      {sections ? (
        <DefaultModelSections sections={[sections.chat, sections.multimodal, sections.tools]} />
      ) : (
        !failed && <Skeleton className="h-60" />
      )}
    </section>
  );
}

export function ProjectDefaultModelsDialog({
  projectId,
  userId,
  owner,
  open,
  intro,
  onClose,
  onOpenModels,
  onModelsPage,
}: {
  projectId: string;
  userId: string | null;
  owner: boolean;
  open: boolean;
  /** A sentence kept over the rows: why the dialog opened by itself (the onboarding). */
  intro?: string;
  onClose: () => void;
  /** Where a row nothing can serve sends the reader: the Models page. */
  onOpenModels: () => void;
  /** The dialog stands over the Models page: the notice has no button that leads there. */
  onModelsPage: boolean;
}) {
  const { sections, tableError } = useDefaultModelRows({
    projectId,
    userId,
    owner,
    active: open,
    onOpenModels,
  });
  useEffect(() => {
    if (tableError) toastError(tableError);
  }, [tableError]);
  const shown = sections ? [sections.chat, sections.multimodal, sections.tools] : [];
  const info = owner ? S.defaultModels.intro : S.defaultModels.introMember;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <div className="flex items-center gap-1">
            <DialogTitle>{S.defaultModels.title}</DialogTitle>
            <InfoPopover subject={S.defaultModels.title}>{info}</InfoPopover>
          </div>
          {intro !== undefined && <DialogDescription>{intro}</DialogDescription>}
        </DialogHeader>
        <DefaultModelSections
          sections={shown}
          onOpenModels={onModelsPage ? undefined : onOpenModels}
        />
        <DialogFooter>
          <DialogClose render={<Button />}>{S.defaultModels.done}</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
