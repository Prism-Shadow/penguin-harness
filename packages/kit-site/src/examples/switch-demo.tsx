import { Label, Switch } from "@prismshadow/penguin-kit"

export function SwitchDemo() {
  return (
    <div className="flex items-center space-x-2">
      <Switch id="auto-compact" />
      <Label htmlFor="auto-compact">Auto-compact context</Label>
    </div>
  )
}
