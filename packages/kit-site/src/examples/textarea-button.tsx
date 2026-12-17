import { Button, Textarea } from "@prismshadow/penguin-kit"

export function TextareaButton() {
  return (
    <div className="grid w-full gap-2">
      <Textarea placeholder="Reply to the agent…" />
      <Button>Send message</Button>
    </div>
  )
}
