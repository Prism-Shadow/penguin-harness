import { useEffect, useState } from "react";
import type { ModelRefDto } from "@prismshadow/penguin-server/api";
import { MicIcon } from "kubai-icons-react/line";
import {
  Button,
  Fold,
  FoldContent,
  FoldTrigger,
  Skeleton,
  Textarea,
  toast,
  useFormDraft,
  useSaving,
} from "@prismshadow/penguin-kit";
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
  S,
} from "@prismshadow/penguin-web/internal";
import { PROJECT_SETTINGS_SCOPE } from "./shared";

/**
 * Dictation's polish, a setting of the multimodal tools plugin: the switch, which writes at once and
 * names the text model it shares with the row above, and the instructions, folded, with a Save of
 * their own. Read again when the bindings change (`refreshKey`): that model is one of them.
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
      if (!job.signal.aborted) toast.error(apiErrorText(e));
    });
    return () => job.abort();
  }, [projectId, refreshKey]);
  const save = async (patch: VoicePolishUpdate): Promise<boolean> => {
    setBusy(true);
    try {
      setSettings(await patchVoicePolish(projectId, patch));
      return true;
    } catch (e) {
      toast.error(apiErrorText(e));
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
  const submit = async () => {
    const next = form.draft.trim();
    if (await onSave({ prompt: next && next !== defaultPrompt ? next : null })) {
      form.adopt(next || defaultPrompt);
      toast.success(S.common.saved);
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
                  onClick={() => form.setDraft(defaultPrompt)}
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
