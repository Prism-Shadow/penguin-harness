import { PuzzleIcon } from "lucide-react"

import { Icon } from "@prismshadow/penguin-kit"

export function IconDemo() {
  return (
    <div className="flex items-center gap-4">
      <Icon name="search" />
      <Icon name="settings" />
      <Icon icon={PuzzleIcon} />
      <Icon src={`${import.meta.env.BASE_URL}images/plugin-mark.svg`} variant="mask" />
      <Icon src={`${import.meta.env.BASE_URL}avatars/02.png`} className="rounded-sm" />
    </div>
  )
}
