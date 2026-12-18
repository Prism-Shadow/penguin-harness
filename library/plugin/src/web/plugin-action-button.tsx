import {
  GlyphIcon,
  IconButton,
  ICONS,
  ICON_SIZE,
  type IconButtonProps,
} from "@prismshadow/penguin-ui";
import { S, type InstallStage } from "@prismshadow/penguin-web/internal";
import { installReading, installStepWords, type DownloadProgress } from "./install-progress";

type PluginActionButtonProps = Pick<IconButtonProps, "label" | "title" | "disabled" | "onClick"> & {
  action: "install" | "open";
};

/** The same icon and emphasis identify an action wherever the plugin is shown. */
export function PluginActionButton({ action, ...props }: PluginActionButtonProps) {
  const install = action === "install";
  return (
    <IconButton
      {...props}
      data-plugin-action={action}
      variant={install ? "primary" : "secondary"}
      size="sm"
      className="size-8 shrink-0"
    >
      <GlyphIcon
        d={install ? ICONS.download : ICONS.play}
        filled={!install}
        size={ICON_SIZE.storeAction}
      />
    </IconButton>
  );
}

/** A settled installation without a launch target has no button. */
export function PluginInstalledMark({ hint }: { hint: string }) {
  return (
    <span
      className="inline-flex size-8 shrink-0 items-center justify-center text-fg-muted"
      role="img"
      aria-label={S.plugins.market.installed}
      data-tooltip={hint}
    >
      <GlyphIcon d={ICONS.check} size={ICON_SIZE.storeAction} />
    </span>
  );
}

/** Keep the running guide reachable even before the server knows the size of the download. */
export function PluginProgressButton({
  name,
  stage,
  progress,
  onClick,
  ...rest
}: {
  name: string;
  stage: InstallStage | null | undefined;
  progress: DownloadProgress | null | undefined;
  onClick: () => void;
}) {
  const step = installStepWords(progress, stage, true);
  const value = installReading(stage, progress)?.value;
  return (
    <IconButton
      {...rest}
      data-plugin-action="progress"
      size="sm"
      className="h-8 min-w-8 shrink-0 text-xs tabular-nums"
      label={`${step} · ${name}`}
      title={`${S.plugins.installModel.progressLabel(name)} · ${step}`}
      aria-busy
      onClick={onClick}
    >
      {value == null ? (
        <GlyphIcon d={ICONS.hourglass} size={ICON_SIZE.storeAction} />
      ) : (
        <span aria-hidden>{Math.floor(value * 100)}%</span>
      )}
    </IconButton>
  );
}
