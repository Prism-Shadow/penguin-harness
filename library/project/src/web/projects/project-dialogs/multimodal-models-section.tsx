import { useNavigate } from "react-router";
import {
  EyeIcon,
  GlobeIcon,
  ImageIcon,
  MicIcon,
  SearchIcon,
  TypeIcon,
  VideoIcon,
  Volume2Icon,
} from "kubai-icons-react/line";
import { Alert, AlertAction, AlertDescription, Button, Skeleton } from "@prismshadow/penguin-kit";
import { useSaving } from "@prismshadow/penguin-ui";
import {
  MULTIMODAL_TOOLS_PACKAGE,
  sameModelRef,
  S,
  modelLabel,
  MissingModels,
  PluginIcon,
  VISION_ROW,
  type DefaultModelSection,
  type PluginIconSource,
  useDefaultModelRows,
} from "@prismshadow/penguin-web/internal";
import { usePluginLibrary } from "@prismshadow/penguin-web/internal-hub";
import {
  SettingsCard,
  SettingsRow,
  type RowIcon,
} from "@prismshadow/penguin-library-setting/web/settings-kit";
import { DictationPolishSettings } from "./dictation-polish-settings";
import { PROJECT_SETTINGS_SCOPE } from "./shared";

/**
 * The Project's multimodal models: the rows of the Models page's Default models dialog without
 * its chat group — the multimodal defaults, then the tool defaults — built by the same hook the
 * dialog uses, so the page and the dialog list the same rows in the same order with the same
 * candidates. Each group is a card of rows: an icon, its name, then its picker (each picker commits
 * its own pick) or that no model can serve it; what to do about that is said once, on top. Dictation's polish follows, when the
 * multimodal tools plugin declares speech recognition. What the page is for is the pane
 * heading's "?".
 */
export function MultimodalModelsSection({
  projectId,
  owner,
}: {
  projectId: string;
  owner: boolean;
}) {
  const navigate = useNavigate();
  // Leaving for the Models page closes Project settings: the dialog lives in the search.
  const openModels = () => void navigate("/models");
  const { table, bindings, sections, tableError, toolsError, saving, reload } = useDefaultModelRows(
    {
      projectId,
      userId: null,
      owner,
      active: true,
      onOpenModels: openModels,
    },
  );
  useSaving(saving, PROJECT_SETTINGS_SCOPE);
  // Whose tool a row without a drawing of its own is; the library knows that plugin's picture.
  const others = new Map(
    (bindings ?? []).flatMap((b) =>
      Object.hasOwn(ROW_ICONS, b.key) ? [] : [[b.key, b.package] as const],
    ),
  );
  const library = usePluginLibrary(null, others.size > 0).value;
  const pluginOf = (key: string): PluginIconSource | undefined => {
    const name = others.get(key);
    if (name === undefined) return undefined;
    return (
      library?.groups.flatMap((g) => g.plugins).find((p) => p.package === name) ?? { package: name }
    );
  };

  const error = toolsError || tableError;
  const loadError = error && (
    <Alert variant="destructive">
      <AlertDescription>{error}</AlertDescription>
      <AlertAction>
        <Button size="sm" variant="outline" onClick={reload}>
          {S.common.retry}
        </Button>
      </AlertAction>
    </Alert>
  );
  if (!table || !bindings || !sections) {
    return (
      loadError || (
        <div className="flex flex-col gap-4" aria-busy="true" aria-label={S.common.loading}>
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-2/3" />
        </div>
      )
    );
  }

  const dictation = bindings.some((b) => b.key === "s2t" && b.package === MULTIMODAL_TOOLS_PACKAGE);
  const shown = [
    { key: sections.multimodal.key, rows: sections.multimodal.rows },
    sections.tools,
  ].filter((section) => section.rows.length > 0);
  return (
    <div className="flex flex-col gap-10">
      {loadError}
      <MissingModels sections={shown} onOpenModels={openModels} />
      {shown.map((section) => (
        <ModelRows key={section.key} section={section} pluginOf={pluginOf} />
      ))}
      {dictation && (
        <DictationPolishSettings
          projectId={projectId}
          owner={owner}
          refreshKey={bindings}
          labelOf={(ref) => {
            const row = table.models.find((m) => sameModelRef(m, ref));
            return row ? modelLabel(row) : ref.modelId;
          }}
        />
      )}
    </div>
  );
}

/** Each row's drawing by its key; a tool another plugin adds has that plugin's icon. */
const ROW_ICONS: Readonly<Record<string, RowIcon>> = {
  t2t: TypeIcon,
  t2i: ImageIcon,
  [VISION_ROW]: EyeIcon,
  t2v: VideoIcon,
  s2t: MicIcon,
  t2s: Volume2Icon,
  search: SearchIcon,
  fetch: GlobeIcon,
};

/** One section as a card of rows: what the model is for, then its picker, or that there is none. */
function ModelRows({
  section,
  pluginOf,
}: {
  section: DefaultModelSection;
  pluginOf: (key: string) => PluginIconSource | undefined;
}) {
  return (
    <div data-default-section={section.key}>
      <SettingsCard title={section.title}>
        {section.rows.map((row) => {
          const icon = ROW_ICONS[row.key];
          const plugin = pluginOf(row.key);
          return (
            <SettingsRow
              key={row.key}
              {...(icon !== undefined ? { icon } : {})}
              {...(plugin !== undefined
                ? { media: <PluginIcon plugin={plugin} size="fill" /> }
                : {})}
              label={row.title}
              description={row.hint}
            >
              {row.control ?? (
                <span className="text-sm text-muted-foreground">{S.defaultModels.none}</span>
              )}
            </SettingsRow>
          );
        })}
      </SettingsCard>
    </div>
  );
}
