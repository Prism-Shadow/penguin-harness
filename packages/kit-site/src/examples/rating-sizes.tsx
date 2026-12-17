import { HeartIcon } from "lucide-react"

import { Rating } from "@prismshadow/penguin-kit"

export default function RatingSizes() {
  return (
    <div className="flex flex-col items-center gap-3">
      <Rating size="sm" defaultValue={3} aria-label="Small" />
      <Rating defaultValue={3} aria-label="Default" />
      <Rating size="lg" defaultValue={3} aria-label="Large" />
      <Rating defaultValue={2} max={3} icon={<HeartIcon />} aria-label="Hearts" />
    </div>
  )
}
