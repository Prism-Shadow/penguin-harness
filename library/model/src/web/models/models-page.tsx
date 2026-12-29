/** The models page: the providers beside one's models, and the ways to add either. */
import { useEffect, useMemo, useState, useDeferredValue } from "react";
import { useSearchParams } from "react-router";
import type { ProviderConnectionUpdate } from "@prismshadow/penguin-server/api";
import { CircleAlertIcon, RotateCcwIcon, SearchIcon } from "lucide-react";
import {
  Alert,
  AlertDescription,
  Button,
  CreateMenu,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  InfoPopover,
  ListDetail,
  ListDetailBack,
  ListDetailContent,
  ListDetailList,
  PageFrame,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderMore,
  PageHeaderSecondary,
  PageHeaderTitle,
  SearchInput,
  Skeleton,
} from "@prismshadow/penguin-kit";
import {
  S,
  useDocumentTitle,
  useProject,
  useAuth,
  useLocale,
  useTheme,
  allGroupKeys,
  groupModelRows,
  sameModelRef,
  useToolBindings,
} from "@prismshadow/penguin-web/internal";
import { AiCreateModal } from "@prismshadow/penguin-web/internal-hub";
import { catalogEntryFor } from "../../model-catalog/index";
import {
  DEFAULTS_VIEW,
  loadChosenProvider,
  providerSections,
  saveChosenProvider,
  shownProvider,
} from "./chosen-provider";
import { ProviderList } from "./provider-list";
import { byKind } from "./model-kinds";
import { ModelTable, type ModelTablePart } from "./model-table";
import { isModelGroupPinned } from "./model-group-pins";
import { DefaultModelsPane, usageTargets, type UsageTarget } from "./default-models";
import { GROUP_PARAM } from "../connect-link";
import { sortModelGroups } from "./model-sort";
import { groupKeyStored } from "./group-header";
import { ProviderMark } from "../brand-mark";
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import { canUse, detectedEnvKeys, refMapKey, rowRef, type RowState } from "./model-rows";
import { AddGroupDialog } from "./add-group-dialog";
import { useConnect } from "./use-connect";
import { useHourTick } from "./use-hour-tick";
import { useModelEditor } from "./use-model-editor";
import { useModelsTable } from "./use-models-table";
import { usePresets } from "./use-presets";
import { useProviderOrder } from "./use-provider-order";
import { useProviderView } from "./use-provider-view";
import { useSpeedTest } from "./use-speed-test";

/** One page a Project: the page stays mounted over a switch, and a dialog or a key typed must not cross it. */
export function ModelsPage() {
  const { currentProject } = useProject();
  return <ProjectModels key={currentProject?.projectId ?? ""} />;
}

function ProjectModels() {
  useDocumentTitle(S.models.title);
  const { currentProject, agents } = useProject();
  const projectId = currentProject?.projectId ?? null;
  const isOwner = currentProject?.role === "owner";
  const userId = useAuth().user?.userId ?? null;
  const { currency } = useTheme();
  /** A sort by name collates in it. */
  const { locale } = useLocale();

  const speed = useSpeedTest(projectId);
  const table = useModelsTable(projectId, speed.clear);
  const { rows, providers, defaultModel, visionModel, usedTokens, adopt, persist, busy } = table;
  /** The plugins' tool bindings, read again with the table, which changes the candidates. */
  const toolBindings = useToolBindings(rows ? projectId : null, null, { refreshKey: rows });
  /** The jobs the row can serve, each marked when it is chosen for it (default-models.tsx). */
  const usageOf = (row: RowState | undefined): UsageTarget[] =>
    row ? usageTargets(rowRef(row), toolBindings.bindings, locale) : [];
  const order = useProviderOrder(projectId);
  const connect = useConnect(projectId, isOwner, table);
  const presets = usePresets(projectId, isOwner, table);
  /** A new provider, from its endpoint or by its models' names. */
  const [addGroupOpen, setAddGroupOpen] = useState<"create" | "import" | null>(null);
  const [aiAddOpen, setAiAddOpen] = useState(false);

  const [query, setQuery] = useState("");
  /** The list filters behind the typing: a key press renders the field first. */
  const filter = useDeferredValue(query);
  /** The entry of the list last chosen in this Project (chosen-provider.ts). */
  const [chosen, setChosen] = useState<string | null>(() => loadChosenProvider(projectId));
  /** One is open: a page with room for one column then shows it in place of the list. */
  const [detail, setDetail] = useState(chosen !== null);
  /** While a search runs, the provider its answer is narrowed to. */
  const [searchIn, setSearchIn] = useState<string | null>(null);
  const scheduleOffsetsKey = useMemo(() => {
    if (rows === null) return "";
    const offsets = new Set<number>();
    for (const row of rows) {
      const schedule = row.offPeak ?? catalogEntryFor(row.provider, row.modelId)?.offPeakDiscount;
      if (schedule !== undefined) offsets.add(schedule.utcOffsetMinutes);
    }
    return [...offsets].sort((a, b) => a - b).join(",");
  }, [rows]);
  const hourTick = useHourTick(scheduleOffsetsKey);

  /** The providers on screen. Sorted anew on the hour: a price sort reads the rate billed now. */
  const groups = useMemo(
    () =>
      rows
        ? sortModelGroups(
            // The usual providers are there to be connected before the Project has a model of theirs.
            groupModelRows(
              rows,
              filter,
              order.order,
              (id) => id === "custom" || (isOwner && isModelGroupPinned(id, order.pins)),
            ),
            order.sorts,
            new Date(hourTick),
            locale,
          )
        : [],
    [rows, filter, order.order, order.pins, isOwner, order.sorts, locale, hourTick],
  );
  /** All that could be shown, a built-in one without models too: a drop is placed among them. */
  const allKeys = useMemo(() => allGroupKeys(rows ?? []), [rows]);
  /** The variables the server saw a value for: the only ones a key hint may promise. */
  const envKeysDetected = useMemo(() => detectedEnvKeys(rows ?? []), [rows]);
  /** While a search runs, the page shows its matches, whoever provides them. */
  const searching = filter.trim() !== "";

  const editor = useModelEditor(projectId, isOwner, table, {
    usageOf,
    toolBindings,
    detectedEnvKeys: envKeysDetected,
  });
  const tableOf = (parts: readonly ModelTablePart[]) => (
    <ModelTable
      parts={parts}
      currency={currency}
      hourTick={hourTick}
      factsOf={(row) => ({
        isDefault: sameModelRef(rowRef(row), defaultModel),
        isVisionModel: sameModelRef(rowRef(row), visionModel),
        inUse: usageOf(row)
          .filter((target) => target.current)
          .map((target) => target.title),
        speed: speed.results.get(refMapKey(row.provider, row.modelId)),
      })}
      onOpen={editor.open}
      onMoveToCustom={isOwner ? (row) => editor.open(row, true) : undefined}
    />
  );
  const provider = useProviderView({
    projectId,
    isOwner,
    table,
    speed,
    order,
    connect,
    presets,
    detectedEnvKeys: envKeysDetected,
    usageOf,
    addModelTo: editor.add,
    tableOf,
  });

  // The model picker's 「配置密钥」: open on the provider, once.
  const [searchParams, setSearchParams] = useSearchParams();
  const groupAsked = searchParams.get(GROUP_PARAM);
  useEffect(() => {
    if (groupAsked === null || rows === null) return;
    const next = new URLSearchParams(searchParams);
    next.delete(GROUP_PARAM);
    setSearchParams(next, { replace: true });
    setQuery("");
    setChosen(groupAsked);
    setDetail(true);
  }, [groupAsked, rows, searchParams, setSearchParams]);

  /** The new provider's connection and its models, in one write; false keeps the dialog up. */
  const importGroup = async (
    nextRows: RowState[],
    name: string,
    connection: ProviderConnectionUpdate,
    done: string,
  ): Promise<boolean> => {
    const ok = await persist(nextRows, defaultModel, visionModel, done, { [name]: connection });
    if (!ok) return false;
    setAddGroupOpen(null);
    return true;
  };

  if (!projectId) return null;

  /** Whether a provider has shown that there is something at its address (canUse). */
  const answered = (providerRows: readonly RowState[]): boolean =>
    providerRows.some((row) => {
      const key = refMapKey(row.provider, row.modelId);
      const result = speed.results.get(key);
      return (
        (usedTokens?.get(key) ?? 0) > 0 ||
        (result !== undefined && result !== "pending" && result.ok && !result.skipped) ||
        sameModelRef(rowRef(row), defaultModel)
      );
    });

  /** The list in its parts, the favourites first in each. */
  const sections = providerSections(groups, {
    usable: (group) =>
      groupKeyStored(providers[group.provider.id]) ||
      group.rows.some((row) => canUse(row, providers[row.provider], answered(group.rows))),
    favourite: (group) => order.favourite(group.provider.id),
    searching,
  });
  const shown = shownProvider(chosen, sections, (group) => group.provider.id);

  const choose = (entry: string | null) => {
    setDetail(true);
    if (searching) {
      setSearchIn(entry);
      return;
    }
    if (entry === null) return;
    setChosen(entry);
    saveChosenProvider(projectId, entry);
  };

  const search = (next: string) => {
    setQuery(next);
    setSearchIn(null);
    // The answer, not the list, is what a narrow page shows as it is typed.
    if (next.trim() !== "") setDetail(true);
  };

  /** A search's answer, in the list's order: what can be used first. */
  const found = [...sections.usable, ...sections.open].filter(
    (group) => searchIn === null || group.provider.id === searchIn,
  );

  return (
    <PageFrame className="style-penguin">
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>
            {S.models.title}
            {!isOwner && (
              <InfoPopover subject={S.models.title}>{S.models.readOnlyHint}</InfoPopover>
            )}
          </PageHeaderTitle>
        </PageHeaderContent>
        <PageHeaderActions>
          {presets.button &&
            (presets.raised ? (
              <PageHeaderSecondary>{presets.button}</PageHeaderSecondary>
            ) : (
              <PageHeaderMore>{presets.button}</PageHeaderMore>
            ))}
          <SearchInput
            size="sm"
            value={query}
            onValueChange={search}
            placeholder={S.models.searchPlaceholder}
            aria-label={S.models.searchLabel}
          />
          <PageHeaderSecondary>
            {/* The AI's way needs no table: a failed load is one of the things it can repair. */}
            {isOwner && (
              <CreateMenu
                label={S.models.addProvider}
                variant="outline"
                ways={[
                  {
                    key: "form",
                    title: S.models.addProviderForm,
                    hint: S.models.addProviderFormHint,
                    disabled: rows === null,
                    onSelect: () => setAddGroupOpen("import"),
                  },
                  {
                    key: "names",
                    title: S.models.addProviderNames,
                    hint: S.models.addProviderNamesHint,
                    disabled: rows === null,
                    onSelect: () => setAddGroupOpen("create"),
                  },
                  {
                    key: "ai",
                    title: S.models.addProviderAi,
                    hint: S.models.addProviderAiHint,
                    onSelect: () => setAiAddOpen(true),
                  },
                ]}
              />
            )}
          </PageHeaderSecondary>
          {isOwner && (
            <PageHeaderMore>
              <Button
                size="sm"
                variant="outline"
                disabled={busy || rows === null}
                onClick={presets.askRestore}
              >
                <RotateCcwIcon />
                {S.models.restoreDefaults}
              </Button>
            </PageHeaderMore>
          )}
        </PageHeaderActions>
      </PageHeader>

      {table.loadError && (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertDescription>{table.loadError}</AlertDescription>
        </Alert>
      )}

      {rows === null ? (
        // A failed load says so above, with nothing below pretending to load.
        table.loadError === null && (
          <ListDetail open={detail} aria-busy="true">
            <ListDetailList aria-label={S.models.title}>
              <div className="flex flex-col gap-3">
                {Array.from({ length: 8 }, (_, i) => (
                  <Skeleton key={i} className="h-5" />
                ))}
              </div>
            </ListDetailList>
            <ListDetailContent>
              <Skeleton className="h-80" />
            </ListDetailContent>
          </ListDetail>
        )
      ) : groups.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <SearchIcon />
            </EmptyMedia>
            <EmptyTitle>{S.models.noSearchResults}</EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" variant="outline" onClick={() => search("")}>
              {S.models.clearSearch}
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        // One that was opened and is gone since leaves the list, not a provider nobody opened.
        <ListDetail open={detail && (searching || shown === chosen)} onOpenChange={setDetail}>
          <ListDetailList aria-label={S.models.title}>
            <ProviderList
              sections={sections}
              shown={searching ? searchIn : shown}
              onChoose={choose}
              searching={searching}
              folded={order.folded}
              onFold={order.toggleFolded}
              // A search shows a part of the list a drop would arrange.
              onReorder={
                searching ? null : (id, beside, after) => order.reorder(allKeys, id, beside, after)
              }
              favourite={order.favourite}
            />
          </ListDetailList>
          <ListDetailContent>
            <ListDetailBack>{S.models.allProviders}</ListDetailBack>
            {searching ? (
              tableOf(
                found.map((group) => ({
                  id: group.provider.id,
                  name: sections.usable.includes(group)
                    ? group.provider.label
                    : `${group.provider.label}, ${S.models.notConnectedYet}`,
                  title: (
                    <span className="flex items-center gap-2">
                      <ProviderMark plain id={group.provider.id} label={group.provider.label} />
                      {group.provider.label}
                      {!sections.usable.includes(group) && (
                        <span className="text-xs font-normal text-muted-foreground">
                          {S.models.notConnectedYet}
                        </span>
                      )}
                    </span>
                  ),
                  // What it found stands as in the provider's own table, without its headings.
                  rows: byKind(group.rows).flatMap((part) => part.rows),
                  group: providers[group.provider.id],
                  answered: answered(group.rows),
                  usable: sections.usable.includes(group),
                })),
              )
            ) : shown === DEFAULTS_VIEW ? (
              <DefaultModelsPane
                projectId={projectId}
                userId={userId}
                owner={isOwner}
                table={table.stored && rows && { ...table.stored, defaultModel, visionModel }}
                onTable={adopt}
              />
            ) : (
              groups
                .filter((group) => group.provider.id === shown)
                .map((group) =>
                  provider.pane(group, sections.usable.includes(group), answered(group.rows)),
                )
            )}
          </ListDetailContent>
        </ListDetail>
      )}

      {provider.dialogs}
      {connect.dialogs}
      {presets.dialogs}
      {projectId !== null && (
        <AiCreateModal
          open={aiAddOpen}
          onClose={() => setAiAddOpen(false)}
          agents={agents}
          title={S.models.aiAddTitle}
          intro={S.models.aiAddIntro}
          placeholder={S.models.aiAddPlaceholder}
          examples={S.models.aiAddExamples.map((example) => ({
            ...example,
            icon: <ProviderMark id={example.key} label={example.key} className="size-5" />,
          }))}
          tail={S.models.aiAddTail(projectId)}
        />
      )}

      <DialogPresence when={rows && addGroupOpen ? { rows, mode: addGroupOpen } : null}>
        {({ rows, mode }, presence) => (
          <AddGroupDialog
            projectId={projectId}
            rows={rows}
            mode={mode}
            onClose={() => setAddGroupOpen(null)}
            onManual={(name) => {
              setAddGroupOpen(null);
              editor.add(name);
            }}
            onImport={importGroup}
            {...presence}
          />
        )}
      </DialogPresence>
      {editor.dialog}
    </PageFrame>
  );
}
