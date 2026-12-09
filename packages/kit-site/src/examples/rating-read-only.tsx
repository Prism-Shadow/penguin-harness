import { Rating } from "@prismshadow/penguin-kit"

export default function RatingReadOnly() {
  return (
    <div className="flex items-center gap-2 text-sm">
      <Rating size="sm" value={4} readOnly aria-label="Average rating" />
      <span className="text-muted-foreground">4.0 from 318 reviews</span>
    </div>
  )
}
