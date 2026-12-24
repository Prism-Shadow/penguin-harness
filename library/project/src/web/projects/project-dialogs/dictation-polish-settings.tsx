import { useCallback, useEffect, useRef, useState } from "react";
import type { ModelRefDto } from "@prismshadow/penguin-server/api";
import { MicIcon } from "kubai-icons-react/line";
import {
  Button,
  Fold,
  FoldContent,
  FoldTrigger,
  Skeleton,
  Textarea,
} from "@prismshadow/penguin-kit";
import { toastError, toastSuccess, useFormDraft, useSaving } from "@prismshadow/penguin-ui";
import {
  SettingsBlock,
  SettingsCard,
  SettingsFormFooter,
  SettingsSwitchRow,
} from "@prismshadow/penguin-library-setting/web/settings-kit";
import {
  getVoicePolish,
  patchVoicePolish,
  type VoicePolishSettings,
  type VoicePolishUpdate,
  apiErrorText,
  ReadFailed,
  S,
} from "@prismshadow/penguin-web/internal";
import { PROJECT_SETTINGS_SCOPE } from "./shared";

/**
 * Dictation's polish, under the operation rows — the multimodal tools plugin's transcript editing
 * (`…/multimodal-tools/voice-polish/settings`): the switch (it commits on click) with the text
 * generation model it uses as its hint — polishing shares that binding's model rather than
 * choosing one of its own — and the instructions, folded, saved by the card's last row.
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
  const [failed, setFailed] = useState<{ cause: unknown } | null>(null);
  /** The newest read: it ends the one before it. */
  const reading = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    reading.current?.abort();
    const job = new AbortController();
    reading.current = job;
    try {
      const read = await getVoicePolish(projectId, null, job.signal);
      if (job.signal.aborted) return;
      setSettings(read);
      setFailed(null);
    } catch (e) {
      if (!job.signal.aborted) setFailed({ cause: e });
    }
  }, [projectId]);
  useEffect(() => {
    void load();
    return () => reading.current?.abort();
  }, [load, refreshKey]);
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
  const failure = failed !== null && (
    <ReadFailed
      title={S.readFailed.dictation}
      cause={failed.cause}
      context={{ what: "dictation's settings could not be loaded" }}
      onRetry={load}
    />
  );
  if (!settings)
    return failure || <Skeleton className="h-12 w-full" aria-label={S.common.loading} />;
  return (
    <>
      {failure}
      <PolishForm settings={settings} owner={owner} busy={busy} labelOf={labelOf} onSave={save} />
    </>
  );
}

/**
 * The card over loaded settings: the switch's row, then the instructions in the kit's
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
    <SettingsCard
      title={S.voice.dictation}
      footer={
        owner && (
          <SettingsFormFooter
            dirty={form.dirty}
            busy={busy && form.dirty}
            onReset={form.reset}
            onSave={() => void submit()}
            saveLabel={S.common.save}
            resetLabel={S.common.reset}
          />
        )
      }
    >
      <SettingsSwitchRow
        icon={MicIcon}
        label={S.voice.polish}
        description={
          model ? S.voice.polishWith(labelOf(model), model.provider) : S.voice.polishNeedsText
        }
        checked={enabled}
        disabled={!owner || busy || (!model && !enabled)}
        onChange={(value) => void onSave({ enabled: value })}
      />
      <SettingsBlock>
        <Fold>
          <FoldTrigger className="-ms-2 text-muted-foreground">{S.voice.prompt}</FoldTrigger>
          <FoldContent keepMounted>
            <div className="flex flex-col items-start gap-2 pt-2">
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
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy || form.draft === defaultPrompt}
                  onClick={restore}
                >
                  {S.voice.restorePrompt}
                </Button>
              )}
            </div>
          </FoldContent>
        </Fold>
      </SettingsBlock>
    </SettingsCard>
  );
}
