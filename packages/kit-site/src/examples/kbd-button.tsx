import { Button } from "@prismshadow/penguin-kit"
import { Kbd } from "@prismshadow/penguin-kit"

export default function KbdButton() {
  return (
    <Button variant="outline">
      Accept{" "}
      <Kbd data-icon="inline-end" className="translate-x-0.5">
        ⏎
      </Kbd>
    </Button>
  )
}
