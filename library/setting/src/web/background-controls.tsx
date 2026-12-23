/**
 * The Appearance page's wallpaper setting: a row like its neighbours (the label, what a picture
 * may be under it, Choose at the end edge; the kit's FileUpload, so a picture can also be dropped
 * on it), and once a picture is set, its preview and the three controls that place it, each a
 * row of the same shape. Each gesture applies at once; a write the browser refuses keeps what
 * was there and says so under the label.
 */
import { useState } from "react";
import { Button, FileUpload, FileUploadTrigger, Slider, Spinner } from "@prismshadow/penguin-kit";
import {
  S,
  BACKGROUND_MODES,
  BACKGROUND_POSITIONS,
  backgroundStyle,
  useBackground,
} from "@prismshadow/penguin-web/internal";
import {
  BACKGROUND_FILE_TYPES,
  BACKGROUND_MAX_BYTES,
  backgroundImageFromFile,
} from "./lib/background-image";
import {
  SettingsBlock,
  SettingsCard,
  SettingsRow,
  SettingsSelectRow,
  sentences,
} from "./settings-kit";
import { BlendIcon, CrosshairIcon, ExpandIcon, ImageIcon } from "kubai-icons-react/line";

export function BackgroundControls({
  setImage,
  setSettings,
}: Pick<ReturnType<typeof useBackground>, "setImage" | "setSettings">) {
  const { image, settings } = useBackground();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const words = S.settings.background;

  function commit(write: () => void) {
    try {
      write();
      setError(null);
    } catch {
      setError(words.storageError);
    }
  }

  async function choose(file: File) {
    if (!BACKGROUND_FILE_TYPES.includes(file.type) || file.size > BACKGROUND_MAX_BYTES) {
      setError(words.fileError);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next = await backgroundImageFromFile(file);
      commit(() => setImage(next));
    } catch {
      setError(words.readError);
    } finally {
      setBusy(false);
    }
  }

  return (
    // The whole card takes a dropped picture, as the button does.
    <FileUpload
      value={[]}
      accept={BACKGROUND_FILE_TYPES.join(",")}
      disabled={busy}
      aria-label={words.choose}
      onValueChange={(files) => {
        const file = files[0];
        if (file !== undefined) void choose(file);
      }}
      // The kit refuses a wrong type or an oversized file before it is read; same words.
      onFileReject={() => setError(words.fileError)}
    >
      <SettingsCard title={words.title}>
        <SettingsRow
          anchor="background"
          icon={ImageIcon}
          label={words.title}
          description={sentences(words.info, words.formats)}
          error={error ?? undefined}
        >
          {image !== null && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => commit(() => setImage(null))}
            >
              {words.remove}
            </Button>
          )}
          <FileUploadTrigger render={<Button size="sm" variant="outline" />}>
            {busy && <Spinner />}
            {busy ? words.loading : image === null ? words.choose : words.replace}
          </FileUploadTrigger>
        </SettingsRow>
        {image !== null && (
          <SettingsBlock>
            <div
              role="img"
              aria-label={words.preview}
              className="relative h-28 overflow-hidden rounded-lg border bg-background"
            >
              <div className="absolute inset-0" style={backgroundStyle(image, settings)} />
            </div>
          </SettingsBlock>
        )}
        {image !== null && (
          <SettingsRow
            icon={BlendIcon}
            label={words.transparency}
            labelId="background-transparency"
          >
            <div className="flex w-56 max-w-full min-w-0 items-center gap-3 @max-md:w-full">
              <Slider
                className="min-w-0 flex-1"
                min={0}
                max={100}
                step={1}
                value={[settings.transparency]}
                aria-label={words.transparency}
                aria-valuetext={`${settings.transparency}%`}
                disabled={busy}
                onValueChange={(value) => {
                  const next = Array.isArray(value) ? value[0] : value;
                  if (typeof next === "number") {
                    commit(() => setSettings({ ...settings, transparency: next }));
                  }
                }}
              />
              <span className="w-10 shrink-0 text-end text-sm tabular-nums">
                {settings.transparency}%
              </span>
            </div>
          </SettingsRow>
        )}
        {image !== null && (
          <SettingsSelectRow
            icon={ExpandIcon}
            label={words.mode}
            value={settings.mode}
            disabled={busy}
            options={BACKGROUND_MODES.map((value) => ({ value, label: words.modes[value] }))}
            onChange={(mode) => commit(() => setSettings({ ...settings, mode }))}
          />
        )}
        {image !== null && (
          <SettingsSelectRow
            icon={CrosshairIcon}
            label={words.position}
            value={settings.position}
            disabled={busy}
            options={BACKGROUND_POSITIONS.map((value) => ({
              value,
              label: words.positions[value],
            }))}
            onChange={(position) => commit(() => setSettings({ ...settings, position }))}
          />
        )}
      </SettingsCard>
    </FileUpload>
  );
}
