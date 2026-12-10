import { Rating } from "@prismshadow/penguin-kit"

export default function RatingReadOnly() {
  return (
    <div className="flex items-center gap-2 text-sm">
      <Rating size="sm" value={4} readOnly aria-label="Your rating" />
      <span className="text-muted-foreground">You rated this reply</span>
    </div>
  )
}
