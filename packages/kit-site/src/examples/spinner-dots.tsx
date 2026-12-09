import { Bubble, BubbleContent, LoadingDots } from "@prismshadow/penguin-kit"

export function SpinnerDots() {
  return (
    <div className="flex flex-col items-start gap-6">
      <Bubble variant="muted">
        <BubbleContent>
          <LoadingDots aria-label="Assistant is writing" />
        </BubbleContent>
      </Bubble>
      <p className="text-muted-foreground flex items-center gap-2 text-sm">
        <LoadingDots aria-hidden />
        Loading sessions
      </p>
      <div className="flex items-end gap-6">
        <LoadingDots className="text-xs" />
        <LoadingDots />
        <LoadingDots className="text-2xl" />
      </div>
    </div>
  )
}
