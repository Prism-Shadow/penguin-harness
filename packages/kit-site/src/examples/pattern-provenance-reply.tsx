import { FileDiffIcon, FilePenIcon } from "lucide-react"

import {
  AgentAvatar,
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

import { tokenRefresh } from "../blocks/demo-data"

// Who changed each file: the agent, the person, or both (demo-data's token-refresh run).
const files = tokenRefresh.files.map((f) => ({
  path: f.path,
  additions: f.added,
  deletions: f.removed,
  by: f.by === "both" ? ["agent", "you"] : ["agent"],
}))

export function PatternProvenanceReply() {
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <Message>
        <MessageContent>
          <MessageHeader className="text-muted-foreground gap-1.5 text-xs">
            {/* The agent's own generated avatar, from its id: never a letter of its name. */}
            <AgentAvatar id="fixer" size={20} />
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
          <ChangesTitle>{`${files.length} files changed`}</ChangesTitle>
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
              <ChangesStat additions={file.additions} deletions={file.deletions} className="max-sm:hidden" />
            </ChangesItem>
          ))}
        </ChangesList>
      </Changes>
    </div>
  )
}
