import { Reasoning, ReasoningContent, ReasoningTrigger } from "@prismshadow/penguin-kit"

export function ReasoningFinished() {
  return (
    <Reasoning duration={12} className="max-w-md">
      <ReasoningTrigger />
      <ReasoningContent>
        The build log shows install and compile finish in under a minute. Image
        optimization takes almost four, and it reruns on every deploy because the
        cache key includes the commit hash.
      </ReasoningContent>
    </Reasoning>
  )
}
