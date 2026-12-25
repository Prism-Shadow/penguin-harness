import { useState } from "react"
import { Button, Checkbox, KeepRoom, Label } from "@prismshadow/penguin-kit"

const parts = ["Projects", "Plugins", "Chats"]
const words = (count: number) => (count === parts.length ? "Back up all" : `Back up ${count} parts`)

export default function KeepRoomDemo() {
  const [chosen, setChosen] = useState(parts)
  return (
    <div className="flex flex-wrap items-center gap-4">
      {parts.map((part) => (
        <Label key={part}>
          <Checkbox
            checked={chosen.includes(part)}
            onCheckedChange={(on) => setChosen(parts.filter((p) => (p === part ? on : chosen.includes(p))))}
          />
          {part}
        </Label>
      ))}
      <Button size="sm" disabled={chosen.length === 0}>
        <KeepRoom room={[words(parts.length), words(2)]} className="justify-items-center">
          {words(chosen.length)}
        </KeepRoom>
      </Button>
    </div>
  )
}
