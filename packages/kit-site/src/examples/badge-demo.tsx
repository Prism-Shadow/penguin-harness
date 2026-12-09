import { Badge } from "@prismshadow/penguin-kit"

export default function BadgeDemo() {
  return (
    <div className="flex w-full flex-wrap justify-center gap-2">
      <Badge>Running</Badge>
      <Badge variant="secondary">Queued</Badge>
      <Badge variant="destructive">Failed</Badge>
      <Badge variant="outline">Draft</Badge>
    </div>
  )
}
