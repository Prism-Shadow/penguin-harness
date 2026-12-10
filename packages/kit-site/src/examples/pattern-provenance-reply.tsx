import { BotIcon, FileDiffIcon, FilePenIcon } from "lucide-react"

import {
  Badge,
  Bubble,
  BubbleContent,
  Changes,
  ChangesHeader,
  ChangesItem,
  ChangesItemIcon,
  ChangesList,
  ChangesPath,
  ChangesStat,
  ChangesTitle,
  Message,
  MessageContent,
  MessageHeader,
} from "@prismshadow/penguin-kit"

// Who changed each file: the agent, the person, or both.
const files = [
  { path: "src/auth/refresh.ts", additions: 2, deletions: 1, by: ["agent"] },
  { path: "src/api/client.ts", additions: 9, deletions: 2, by: ["agent", "you"] },
  { path: "src/auth/refresh.test.ts", additions: 42, deletions: 0, by: ["you"] },
]

export function PatternProvenanceReply() {
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <Message>
        <MessageContent>
          <MessageHeader className="text-muted-foreground gap-1.5 text-xs">
            <span className="bg-muted text-foreground flex size-5 items-center justify-center rounded-full">
              <BotIcon aria-hidden="true" className="size-3" />
            </span>
            <span className="text-foreground font-medium">Fixer</span>
            <span>Claude Opus 5.5</span>
          </MessageHeader>
          <Bubble variant="ghost">
            <BubbleContent>The refresh ran after the token expired. I moved it 30 seconds earlier.</BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
      <Changes>
        <ChangesHeader>
          <FileDiffIcon />
          <ChangesTitle>3 files changed</ChangesTitle>
        </ChangesHeader>
        <ChangesList>
          {files.map((file) => (
            <ChangesItem key={file.path}>
              <ChangesItemIcon>
                <FilePenIcon />
              </ChangesItemIcon>
              <ChangesPath path={file.path} />
              <span className="me-2 flex shrink-0 gap-1">
                {file.by.includes("agent") ? <Badge variant="secondary">Agent</Badge> : null}
                {file.by.includes("you") ? <Badge variant="outline">You</Badge> : null}
              </span>
              <ChangesStat additions={file.additions} deletions={file.deletions} />
            </ChangesItem>
          ))}
        </ChangesList>
      </Changes>
    </div>
  )
}
