import {
  GlyphIcon,
  IconButton,
  ICONS,
  ICON_SIZE,
  type IconButtonProps,
} from "@prismshadow/penguin-ui";

type PluginActionButtonProps = Pick<
  IconButtonProps,
  "label" | "title" | "variant" | "size" | "disabled" | "onClick"
> & { action: "install" | "open" };

/** Hover deepens the arrow and pressing softens it, with a fixed target and focus ring. */
export function PluginActionButton({ action, size = "sm", ...props }: PluginActionButtonProps) {
  return (
    <IconButton
      {...props}
      size={size}
      className="group/plugin-action shrink-0 motion-reduce:transition-none"
    >
      <GlyphIcon
        d={action === "install" ? ICONS.download : ICONS.arrowUpRight}
        size={ICON_SIZE.iconButton}
        className={
          props.disabled
            ? ""
            : "opacity-85 group-hover/plugin-action:opacity-100 group-focus-visible/plugin-action:opacity-100 group-active/plugin-action:opacity-60 motion-safe:transition-opacity"
        }
      />
    </IconButton>
  );
}
