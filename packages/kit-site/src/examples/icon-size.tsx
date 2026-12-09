import { Icon } from "@prismshadow/penguin-kit"

export function IconSize() {
  return (
    <div className="flex items-end gap-4">
      <Icon name="settings" size="xs" />
      <Icon name="settings" size="sm" />
      <Icon name="settings" />
      <Icon name="settings" size="lg" />
    </div>
  )
}
