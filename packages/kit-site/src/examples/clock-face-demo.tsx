import { ClockFace } from "@prismshadow/penguin-kit"

export function ClockFaceDemo() {
  return (
    <div className="flex items-center gap-6">
      <ClockFace hour={10} minute={8} label="10:08" />
      <ClockFace hour={18} minute={30} second={12} label="18:30:12" className="size-24" />
    </div>
  )
}
