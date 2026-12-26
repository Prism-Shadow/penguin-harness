/**
 * A Lucide icon drawn from its id ("chart-column"), for a manifest that names an icon rather than
 * importing one (an App Center app's `appCenter.icon`). Loaded on demand (`LucideByName` in
 * lib/lucide-mark.ts, used by the App Center's app-icon-of.tsx), with the drawing itself fetched
 * per icon (lucide-react's DynamicIcon), so a page that never draws an icon by name ships none of
 * them. An id Lucide does not have draws `fallback`.
 */
import type { ComponentProps, ComponentType } from "react";
import { DynamicIcon, iconNames, type IconName } from "lucide-react/dynamic";

const known = new Set<string>(iconNames);

export default function LucideByName({
  name,
  fallback: Fallback,
  ...props
}: ComponentProps<"svg"> & { name: string; fallback: ComponentType<ComponentProps<"svg">> }) {
  if (!known.has(name)) return <Fallback {...props} />;
  return (
    <DynamicIcon
      name={name as IconName}
      {...(props as Omit<ComponentProps<typeof DynamicIcon>, "name">)}
    />
  );
}
