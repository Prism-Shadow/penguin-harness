"use client"

import {
  ContextUsage,
  ContextUsageBody,
  ContextUsageContent,
  ContextUsageFooter,
  ContextUsageHeader,
  ContextUsageItem,
  ContextUsageTrigger,
} from "@prismshadow/penguin-kit"

export function ContextUsageDemo() {
  return (
    <ContextUsage used={84_300} max={200_000}>
      <ContextUsageTrigger />
      <ContextUsageContent>
        <ContextUsageHeader />
        <ContextUsageBody>
          <ContextUsageItem value={61_200}>Messages</ContextUsageItem>
          <ContextUsageItem value={14_900}>Tool results</ContextUsageItem>
          <ContextUsageItem value={6_400}>System prompt</ContextUsageItem>
          <ContextUsageItem value={1_800}>Memory</ContextUsageItem>
        </ContextUsageBody>
        <ContextUsageFooter>
          <span>Cost so far</span>
          <span className="text-foreground">$0.42</span>
        </ContextUsageFooter>
      </ContextUsageContent>
    </ContextUsage>
  )
}
