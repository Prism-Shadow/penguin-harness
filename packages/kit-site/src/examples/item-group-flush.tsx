import { CircleCheckIcon, CircleDashedIcon } from "lucide-react"

import {
  GlideHighlight,
  ItemActions,
  ItemButton,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  Section,
  SectionContent,
  SectionHeader,
  SectionTitle,
} from "@prismshadow/penguin-kit"

const events = [
  { title: "Check the nightly run", time: "8:00 AM", Icon: CircleCheckIcon },
  { title: "Write the weekly notes", time: "10:30 AM", Icon: CircleDashedIcon },
  { title: "Read the open reviews", time: "4:00 PM", Icon: CircleDashedIcon },
]

export default function ItemGroupFlush() {
  return (
    <Section className="w-full max-w-md">
      <SectionHeader>
        <SectionTitle>Today</SectionTitle>
      </SectionHeader>
      <SectionContent>
        <GlideHighlight render={<ItemGroup flush className="gap-1" />}>
          {events.map(({ title, time, Icon }) => (
            <ItemButton key={title} size="sm">
              <ItemMedia variant="icon">
                <Icon />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>{title}</ItemTitle>
              </ItemContent>
              <ItemActions className="text-muted-foreground tabular-nums">{time}</ItemActions>
            </ItemButton>
          ))}
        </GlideHighlight>
      </SectionContent>
    </Section>
  )
}
