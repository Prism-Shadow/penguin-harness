import { Skeleton } from "@prismshadow/penguin-kit"

export default function SkeletonDelay() {
  return (
    // Fades in after 400ms: a load that finishes sooner shows no placeholder at all.
    <div
      aria-busy="true"
      className="animate-in fade-in flex w-full max-w-sm flex-col gap-2 [animation-delay:400ms] [animation-fill-mode:backwards]"
    >
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-5/6" />
    </div>
  )
}
