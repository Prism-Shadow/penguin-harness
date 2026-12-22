import {
  EntityCardAction,
  GlyphIcon,
  IconButton,
  ICONS,
  ICON_SIZE,
  progressPercent,
  type IconButtonProps,
} from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";

type PluginActionButtonProps = Pick<IconButtonProps, "label" | "title" | "disabled" | "onClick"> & {
  action: "install" | "open";
  /** On the detail page, keep the action visible next to its glyph. */
  text?: string;
};

/** The same icon and emphasis identify an action wherever the plugin is shown. */
export function PluginActionButton({
  action,
  text,
  label,
  title,
  ...props
}: PluginActionButtonProps) {
  const install = action === "install";
  const glyph = install ? ICONS.download : ICONS.handGrab;
  const variant = install ? "primary" : "secondary";
  if (text !== undefined) {
    return (
      <EntityCardAction
        {...props}
        data-plugin-action={action}
        variant={variant}
        glyph={glyph}
        words="always"
        label={text}
        name={label}
        {...(title !== undefined && title !== text ? { hint: title } : {})}
      />
    );
  }
  return (
    <IconButton
      {...props}
      data-plugin-action={action}
      label={label}
      title={title}
      variant={variant}
      size="sm"
      className="size-8 shrink-0"
    >
      <GlyphIcon d={glyph} size={ICON_SIZE.storeAction} />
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
  step,
  value,
  onClick,
  ...rest
}: {
  name: string;
  step: string;
  value: number | undefined;
  onClick: () => void;
}) {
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
      {value === undefined ? (
        <GlyphIcon d={ICONS.hourglass} size={ICON_SIZE.storeAction} />
      ) : (
        <span aria-hidden>{progressPercent(value)}%</span>
      )}
    </IconButton>
  );
}
