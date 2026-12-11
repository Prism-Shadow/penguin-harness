import { useNavigate } from "react-router";
import {
  Alert,
  AlertAction,
  AlertDescription,
  Button,
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  FieldTitle,
  Skeleton,
} from "@prismshadow/penguin-kit";
import { useSaving, type DefaultModelSection } from "@prismshadow/penguin-ui";
import {
  MULTIMODAL_TOOLS_PACKAGE,
  sameModelRef,
  S,
  modelLabel,
  useDefaultModelRows,
} from "@prismshadow/penguin-web/internal";
import { DictationPolishSettings } from "./dictation-polish-settings";
import { PROJECT_SETTINGS_SCOPE } from "./shared";

/**
 * The Project's multimodal models: the rows of the Models page's Default models dialog without
 * its chat group — the multimodal defaults, then the tool defaults — built by the same hook the
 * dialog uses, so the page and the dialog list the same rows in the same order with the same
 * candidates and empty states. Each row is a responsive field: its name and what it is used for,
 * then its picker (each picker commits its own pick). Dictation's polish follows, when the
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
  const { table, bindings, sections, tableError, toolsError, saving, reload } = useDefaultModelRows(
    {
      projectId,
      userId: null,
      owner,
      active: true,
      // Leaving for the Models page closes Project settings: the dialog lives in the search.
      onOpenModels: () => void navigate("/models"),
    },
  );
  useSaving(saving, PROJECT_SETTINGS_SCOPE);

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
    <div className="flex flex-col gap-6">
      {loadError}
      {shown.map((section, i) => (
        <ModelRows key={section.key} section={section} separated={i > 0} />
      ))}
      {dictation && (
        <>
          <FieldSeparator />
          <DictationPolishSettings
            projectId={projectId}
            owner={owner}
            refreshKey={bindings}
            labelOf={(ref) => {
              const row = table.models.find((m) => sameModelRef(m, ref));
              return row ? modelLabel(row) : ref.modelId;
            }}
          />
        </>
      )}
    </div>
  );
}

/**
 * One section's rows, as fields: the row's name and the line kept under it, beside its picker —
 * or, when nothing can serve the row, the sentence that says why and the action that would make
 * a candidate appear.
 */
function ModelRows({ section, separated }: { section: DefaultModelSection; separated: boolean }) {
  return (
    <>
      {separated && <FieldSeparator />}
      <FieldSet data-default-section={section.key}>
        {section.title !== undefined && <FieldLegend variant="label">{section.title}</FieldLegend>}
        <FieldGroup>
          {section.rows.map((row) => (
            <Field key={row.key} orientation="responsive" data-default-row={row.key}>
              <FieldContent>
                <FieldTitle>{row.title}</FieldTitle>
                {row.hint !== undefined && <FieldDescription>{row.hint}</FieldDescription>}
              </FieldContent>
              <div className="w-full min-w-0 sm:w-64 sm:shrink-0">
                {row.control ??
                  (row.empty && (
                    <FieldDescription>
                      {row.empty.text}
                      {row.empty.action && (
                        <>
                          {" "}
                          <Button
                            variant="link"
                            size="sm"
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
    </>
  );
}
