import { ClockIcon, DatabaseIcon } from "lucide-react"

import {
  ChatHeader,
  ChatHeaderActions,
  ChatHeaderContent,
  ChatHeaderStats,
  ChatHeaderTitle,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  IconText,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@prismshadow/penguin-kit"

const facts = [
  { term: "Tokens", value: "19.9k" },
  { term: "Time taken", value: "1m 12s" },
]

export function ChatHeaderStatsDemo() {
  return (
    <div className="w-full max-w-2xl overflow-hidden rounded-xl border">
      <ChatHeader>
        <ChatHeaderContent>
          <ChatHeaderTitle>Fix flaky e2e in session list</ChatHeaderTitle>
        </ChatHeaderContent>
        <ChatHeaderActions>
          <Popover>
            <PopoverTrigger render={<ChatHeaderStats label="Session details" />}>
              <IconText icon={<DatabaseIcon />} label="Tokens">
                19.9k
              </IconText>
              <IconText icon={<ClockIcon />} label="Time taken">
                1m 12s
              </IconText>
            </PopoverTrigger>
            <PopoverContent align="end">
              <DescriptionList size="sm">
                {facts.map((fact) => (
                  <DescriptionListItem key={fact.term}>
                    <DescriptionListTerm>{fact.term}</DescriptionListTerm>
                    <DescriptionListDetails>{fact.value}</DescriptionListDetails>
                  </DescriptionListItem>
                ))}
              </DescriptionList>
            </PopoverContent>
          </Popover>
        </ChatHeaderActions>
      </ChatHeader>
    </div>
  )
}
