/**
 * The Project's Default model settings dialog, wired to the server: a kit Dialog whose body is the
 * settings form's FieldSets, one per group, each default a responsive Field (its name and hint,
 * then its picker).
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
 * foot holds one button, which closes the dialog); a row nothing can serve says so and points at
 * the Models page, where a provider is connected. A member sees the same rows, read-only. What
 * the defaults are is behind a "?" beside the title; a sentence under it says why the dialog
 * opened on its own, when it did.
 *
 * The rows come from one builder, `useDefaultModelRows`, and are laid out by one component,
 * `DefaultModelSections`: the dialog shows all three groups, and Project settings › Multimodal
 * models shows the multimodal and tool groups, so the two lists cannot differ in order, names,
 * candidates or empty states.
 */
import { Fragment, useCallback, useEffect, useState, type ReactNode } from "react";
import { CircleHelpIcon } from "lucide-react";
import type { ModelInfo, ModelRefDto, ModelsResponse } from "@prismshadow/penguin-server/api";
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  FieldTitle,
  Popover,
  PopoverContent,
  PopoverTrigger,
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
  /** A line kept under the title: what this default is used for. */
  hint?: string;
  /** The picker. Absent: nothing can serve the row, and `empty` stands in its place. */
  control?: ReactNode;
  /** What stands in for the picker when nothing can serve the row. */
  empty?: { text: string; action?: { label: string; onClick: () => void } };
}

/** A run of rows under one legend. */
export interface DefaultModelSection {
  key: string;
  title?: string;
  /** A secondary group: its legend and names read quieter. */
  quiet?: boolean;
  rows: readonly DefaultModelRow[];
}

/**
 * Each section as a FieldSet under its legend, a separator between them; a section with no rows
 * is left out. A row is a responsive Field: its name and hint, then its picker (or, when nothing
 * can serve it, why, and the way to the Models page).
 */
export function DefaultModelSections({ sections }: { sections: readonly DefaultModelSection[] }) {
  const shown = sections.filter((section) => section.rows.length > 0);
  return (
    <FieldGroup>
      {shown.map((section, index) => (
        <Fragment key={section.key}>
          {index > 0 && <FieldSeparator />}
          <FieldSet data-default-section={section.key}>
            {section.title !== undefined && (
              <FieldLegend variant={section.quiet === true ? "label" : "legend"}>
                {section.title}
              </FieldLegend>
            )}
            <FieldGroup>
              {section.rows.map((row) => (
                <Field key={row.key} orientation="responsive" data-default-row={row.key}>
                  <FieldContent>
                    <FieldTitle className={section.quiet === true ? "font-normal" : undefined}>
                      {row.title}
                    </FieldTitle>
                    {row.hint !== undefined && <FieldDescription>{row.hint}</FieldDescription>}
                  </FieldContent>
                  <div className="min-w-0 @md/field-group:max-w-64 @md/field-group:min-w-64">
                    {row.control ??
                      (row.empty && (
                        <FieldDescription>
                          {row.empty.text}
                          {row.empty.action && (
                            <>
                              {" "}
                              <Button
                                variant="link"
                                size="xs"
                                className="h-auto p-0"
                                onClick={row.empty.action.onClick}
                              >
                                {row.empty.action.label}
                              </Button>
                            </>
                          )}
                        </FieldDescription>
                      ))}
                  </div>
                </Field>
              ))}
            </FieldGroup>
          </FieldSet>
        </Fragment>
      ))}
    </FieldGroup>
  );
}

const refKey = (model: ModelRefDto) => JSON.stringify([model.provider, model.modelId]);

/** The rows of the Project's default models, by group. */
export interface DefaultModelGroups {
  chat: DefaultModelSection;
  multimodal: DefaultModelSection;
  /** Web search, page reading and other plugins' bindings: shown quieter. */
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
}: {
  projectId: string;
  /** Whose new-chat draft pin a chat default releases; null leaves drafts alone. */
  userId: string | null;
  owner: boolean;
  active: boolean;
  /** Where a row nothing can serve sends the reader: the Models page. */
  onOpenModels: () => void;
}) {
  const { locale } = useLocale();
  const tools = useToolBindings(active ? projectId : null, null);
  const [table, setTable] = useState<ModelsResponse | null>(null);
  const [tableError, setTableError] = useState("");
  const [writing, setWriting] = useState(false);
  const load = useCallback(() => {
    setTableError("");
    api.getModels(projectId, null).then(setTable, (e: unknown) => setTableError(apiErrorText(e)));
  }, [projectId]);
  useEffect(() => {
    if (active) load();
  }, [active, load]);

  const busy = writing || tools.busy || !owner;
  const adopt = (next: ModelsResponse) => {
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
  const empty: DefaultModelRow["empty"] = {
    text: S.defaultModels.empty,
    action: { label: S.defaultModels.emptyAction, onClick: onOpenModels },
  };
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
      clearLabel?: string;
      /** Something serves the row while nothing is chosen: the picker shows even with no candidate. */
      covered?: boolean;
    } = {},
  ): DefaultModelRow => ({
    key,
    title,
    ...(options.hint !== undefined ? { hint: options.hint } : {}),
    ...(choices.length === 0 && value === undefined && options.covered !== true
      ? { empty }
      : {
          control: (
            <ModelCatalogSelect
              variant="form"
              purpose={options.purpose ?? "tool"}
              title={title}
              models={choices}
              value={value ?? null}
              emptyLabel={options.emptyLabel ?? S.voice.unbound}
              disabled={busy}
              onChange={onPick}
              onOpenModels={onOpenModels}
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
    return pickerRow(
      binding.key,
      binding.title[locale],
      binding.candidates.flatMap((ref) => byKey.get(refKey(ref)) ?? []),
      binding.model,
      (model) => {
        if (!sameModelRef(model, binding.model)) void tools.bind(binding.key, model);
      },
      {
        ...(binding.model ? { onClear: () => void tools.bind(binding.key, null) } : {}),
        ...(follows && defaultChat
          ? {
              emptyLabel: S.defaultModels.followsDefault(modelLabel(defaultChat)),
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
          { purpose: "chat" },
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
          quiet: true,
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
      load();
    },
    sections,
  };
}

export function ProjectDefaultModelsDialog({
  projectId,
  userId,
  owner,
  open,
  intro,
  onClose,
  onOpenModels,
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
            {/* p4: InfoPopover */}
            <Popover>
              <PopoverTrigger
                openOnHover
                delay={150}
                render={
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={S.common.moreInfoAbout(S.defaultModels.title)}
                    className="text-muted-foreground"
                  />
                }
              >
                <CircleHelpIcon />
              </PopoverTrigger>
              <PopoverContent className="w-auto max-w-80">{info}</PopoverContent>
            </Popover>
          </div>
          {intro !== undefined && <DialogDescription>{intro}</DialogDescription>}
        </DialogHeader>
        <DefaultModelSections
          sections={sections ? [sections.chat, sections.multimodal, sections.tools] : []}
        />
        <DialogFooter>
          <DialogClose render={<Button />}>{S.defaultModels.done}</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
