import { Label } from "@prismshadow/penguin-kit"
import { Switch } from "@prismshadow/penguin-kit"

export function SwitchDemo() {
  return (
    <div className="flex items-center space-x-2">
      <Switch id="airplane-mode" />
      <Label htmlFor="airplane-mode">Airplane mode</Label>
    </div>
  )
}
