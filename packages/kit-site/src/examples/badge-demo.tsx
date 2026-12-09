import { Badge } from "@prismshadow/penguin-kit"

export default function BadgeDemo() {
  return (
    <div className="flex w-full flex-wrap justify-center gap-2">
      <Badge>New</Badge>
      <Badge variant="secondary">Running</Badge>
      <Badge variant="destructive">Failed</Badge>
      <Badge variant="outline">Queued</Badge>
    </div>
  )
}
