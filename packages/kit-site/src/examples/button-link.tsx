import { Button } from "@prismshadow/penguin-kit"

export default function ButtonLink() {
  return (
    <div className="flex max-w-xs flex-col items-start text-sm">
      <p>The agent stopped at the spending limit for today.</p>
      <Button variant="link" size="sm">
        Change the limit
      </Button>
    </div>
  )
}
