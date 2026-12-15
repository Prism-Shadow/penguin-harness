/**
 * A Lucide icon drawn from its id ("chart-column"), for data that names an icon rather than
 * importing one: an app's manifest. Loaded on demand, with the drawing itself fetched per icon
 * (lucide-react's DynamicIcon), so a page that never draws an icon by name ships none of them.
 * An id Lucide does not have draws `fallback`.
 */
import * as React from "react"
import { DynamicIcon, iconNames, type IconName } from "lucide-react/dynamic"

const known = new Set<string>(iconNames)

export default function LucideByName({
  name,
  fallback: Fallback,
  ...props
}: React.ComponentProps<"svg"> & {
  name: string
  fallback: React.ComponentType<React.ComponentProps<"svg">>
}) {
  if (!known.has(name)) return <Fallback {...props} />
  return <DynamicIcon name={name as IconName} {...(props as Omit<React.ComponentProps<typeof DynamicIcon>, "name">)} />
}
