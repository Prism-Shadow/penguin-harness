import { useEffect, useState } from "react";
import type { ModelRefDto } from "@prismshadow/penguin-server/api";
import {
  Button,
  FieldGroup,
  FieldLegend,
  FieldSet,
  Fold,
  FoldContent,
  FoldTrigger,
  Skeleton,
  Spinner,
  Textarea,
} from "@prismshadow/penguin-kit";
import { toastError, toastSuccess, useFormDraft, useSaving } from "@prismshadow/penguin-ui";
import { SwitchField } from "@prismshadow/penguin-library-setting/web/settings-kit";
import {
  getVoicePolish,
  patchVoicePolish,
  type VoicePolishSettings,
  type VoicePolishUpdate,
  apiErrorText,
  S,
} from "@prismshadow/penguin-web/internal";
import { PROJECT_SETTINGS_SCOPE } from "./shared";

/**
 * Dictation's polish, under the operation rows — the multimodal tools plugin's transcript editing
 * (`…/multimodal-tools/voice-polish/settings`): the switch (it commits on click) with the text
 * generation model it uses as its hint — polishing shares that binding's model rather than
 * choosing one of its own — and the instructions, folded, which save with their own button.
 * Read again when the bindings change (`refreshKey`), since the model in the hint is one of them.
 */
export function DictationPolishSettings({
  projectId,
  owner,
  refreshKey,
  labelOf,
}: {
  projectId: string;
  owner: boolean;
  refreshKey?: unknown;
  /** A model's name as the pickers above show it. */
  labelOf: (model: ModelRefDto) => string;
}) {
  const [settings, setSettings] = useState<VoicePolishSettings | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const job = new AbortController();
    getVoicePolish(projectId, null, job.signal).then(setSettings, (e: unknown) => {
      if (!job.signal.aborted) toastError(apiErrorText(e));
    });
    return () => job.abort();
  }, [projectId, refreshKey]);
  const save = async (patch: VoicePolishUpdate): Promise<boolean> => {
    setBusy(true);
    try {
      setSettings(await patchVoicePolish(projectId, patch));
      return true;
    } catch (e) {
      toastError(apiErrorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  if (!settings) return <Skeleton className="h-12 w-full" aria-label={S.common.loading} />;
  return (
    <PolishForm settings={settings} owner={owner} busy={busy} labelOf={labelOf} onSave={save} />
  );
}

/**
 * The form over loaded settings: the switch as a switch field, then the instructions in the kit's
 * Fold (a real button with `aria-expanded`; its panel kept in the DOM, hidden, while folded).
 */
function PolishForm({
  settings,
  owner,
  busy,
  labelOf,
  onSave,
}: {
  settings: VoicePolishSettings;
  owner: boolean;
  busy: boolean;
  labelOf: (model: ModelRefDto) => string;
  onSave: (patch: VoicePolishUpdate) => Promise<boolean>;
}) {
  const { enabled, prompt, defaultPrompt, model } = settings;
  const form = useFormDraft(prompt, { scope: PROJECT_SETTINGS_SCOPE });
  useSaving(busy, PROJECT_SETTINGS_SCOPE);
  const restore = () => form.setDraft(defaultPrompt);
  const submit = async () => {
    const next = form.draft.trim();
    if (await onSave({ prompt: next && next !== defaultPrompt ? next : null })) {
      form.adopt(next || defaultPrompt);
      toastSuccess(S.common.saved);
    }
  };
  return (
    <FieldSet>
      <FieldLegend variant="label">{S.voice.dictation}</FieldLegend>
      <FieldGroup>
        <SwitchField
          label={S.voice.polish}
          description={
            model ? S.voice.polishWith(labelOf(model), model.provider) : S.voice.polishNeedsText
          }
          checked={enabled}
          disabled={!owner || busy || (!model && !enabled)}
          onChange={(value) => void onSave({ enabled: value })}
        />
        <Fold>
          <FoldTrigger className="-ms-2 text-muted-foreground">{S.voice.prompt}</FoldTrigger>
          <FoldContent keepMounted>
            <div className="flex flex-col gap-3 pt-2">
              <Textarea
                aria-label={S.voice.prompt}
                rows={8}
                maxLength={8000}
                value={form.draft}
                readOnly={!owner}
                disabled={busy}
                onChange={(e) => form.setDraft(e.target.value)}
              />
              {owner && (
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy || form.draft === defaultPrompt}
                    onClick={restore}
                  >
                    {S.voice.restorePrompt}
                  </Button>
                  <Button size="sm" disabled={!form.dirty || busy} onClick={() => void submit()}>
                    {busy && <Spinner />}
                    {S.common.save}
                  </Button>
                </div>
              )}
            </div>
          </FoldContent>
        </Fold>
      </FieldGroup>
    </FieldSet>
  );
}
