import { BotIcon, FileDiffIcon, FilePenIcon, GitCommitHorizontalIcon } from "lucide-react"
import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockHeader,
  CodeBlockTitle,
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
  cn,
  Message,
  MessageContent,
  Status,
} from "@prismshadow/penguin-kit"

import { Line, Pin } from "../pattern-art"
import { AgentSays, C, Pane, UserSays, useT } from "./common"

/* Who did what: the agent's name on its reply, what it is doing now, who changed each file, and
   the commit trailer. */

const files = [
  { path: "src/auth/refresh.ts", add: 18, del: 4, who: "agent" },
  { path: "src/auth/session.ts", add: 5, del: 1, who: "both" },
  { path: "src/auth/config.ts", add: 3, del: 1, who: "you" },
]

function FilesByWho({ marked = true, pin = false }: { marked?: boolean; pin?: boolean }) {
  const t = useT()
  return (
    <div className="relative w-full">
      <Changes className="w-full">
        <ChangesHeader>
          <FileDiffIcon />
          <ChangesTitle>{t("3 files changed", "改动了 3 个文件")}</ChangesTitle>
        </ChangesHeader>
        <ChangesList>
          {files.map((f) => (
            <ChangesItem key={f.path}>
              <ChangesItemIcon>
                <FilePenIcon />
              </ChangesItemIcon>
              <ChangesPath path={f.path} />
              {marked ? (
                <span className="me-2 flex shrink-0 gap-1">
                  {f.who !== "you" ? <Badge variant="secondary">Agent</Badge> : null}
                  {f.who !== "agent" ? <Badge variant="outline">{t("You", "你")}</Badge> : null}
                </span>
              ) : null}
              <ChangesStat additions={f.add} deletions={f.del} className="max-sm:hidden" />
            </ChangesItem>
          ))}
        </ChangesList>
      </Changes>
      {pin ? <Pin n={3} className="top-1/2 -left-8 -translate-y-1/2" /> : null}
    </div>
  )
}

/** The commit message, in the kit's CodeBlock under a header naming the commit. */
function Commit({ trailer = true, className }: { trailer?: boolean; className?: string }) {
  const message = trailer
    ? "Fix token refresh before expiry\n\nCo-authored-by: Fixer (Claude Opus 5.5) <agent@penguin.ooo>"
    : "Fix token refresh before expiry"
  return (
    <CodeBlock size="sm" className={className} lang="en">
      <CodeBlockHeader>
        <GitCommitHorizontalIcon aria-hidden="true" />
        <CodeBlockTitle>a3f9c21</CodeBlockTitle>
      </CodeBlockHeader>
      <CodeBlockContent wrap>{message}</CodeBlockContent>
    </CodeBlock>
  )
}

export function ProvenanceHero() {
  const t = useT()
  return (
    <div className="flex w-full max-w-md flex-col gap-4 pl-8 text-sm sm:pl-0">
      <UserSays>{t("The token refresh test fails. Fix it.", "令牌刷新的测试失败了，修一下。")}</UserSays>
      <div className="relative">
        <AgentSays byline>
          <p>
            {t(
              "The refresh ran after the token expired. I moved it 30 seconds earlier.",
              "刷新发生在令牌过期之后，我把它提前了 30 秒。",
            )}
          </p>
        </AgentSays>
        <Pin n={1} className="top-0 -left-8" />
      </div>
      <div className="relative">
        <Status status="running">
          {t("Pushing", "正在推送")} <C>fix/refresh</C>
        </Status>
        <Pin n={2} className="top-1/2 -left-8 -translate-y-1/2" />
      </div>
      <FilesByWho pin />
      <div className="relative">
        <Commit />
        <Pin n={4} className="top-1/2 -left-8 -translate-y-1/2" />
      </div>
    </div>
  )
}

export const provenanceArt = {
  "provenance-commit-trailer": () => <Commit className="w-full" />,
  "provenance-commit-bare": () => <Commit className="w-full" trailer={false} />,
  "provenance-files-marked": () => <FilesByWho />,
  "provenance-files-unmarked": () => <FilesByWho marked={false} />,
  "provenance-reply-named": function Named() {
    const t = useT()
    return (
      <Pane className="flex flex-col gap-3 p-3">
        <UserSays>{t("Fix the refresh test.", "修一下刷新的测试。")}</UserSays>
        <AgentSays byline>
          <p>{t("Moved the refresh 30 seconds earlier.", "把刷新提前了 30 秒。")}</p>
        </AgentSays>
      </Pane>
    )
  },
  "provenance-reply-anonymous": function Anonymous() {
    const t = useT()
    return (
      <Pane className="flex flex-col gap-3 p-3">
        <UserSays>{t("Fix the refresh test.", "修一下刷新的测试。")}</UserSays>
        <Message align="end">
          <MessageContent>
            <Bubble variant="muted" align="end">
              <BubbleContent>{t("Moved the refresh 30 seconds earlier.", "把刷新提前了 30 秒。")}</BubbleContent>
            </Bubble>
          </MessageContent>
        </Message>
      </Pane>
    )
  },
}

export function ProvenanceThumb() {
  return (
    <div className="bg-card ring-foreground/10 flex w-44 flex-col gap-2 rounded-lg p-2.5 ring-1">
      <span className="flex items-center gap-1.5">
        <span className="bg-muted flex size-3.5 items-center justify-center rounded-full">
          <BotIcon aria-hidden="true" className="size-2" />
        </span>
        <Line className="w-1/3" />
      </span>
      <Line className="w-4/5" />
      <Line className="w-3/5" />
      <span className="mt-1 flex flex-col gap-1 rounded-md border p-1.5">
        {[0, 1].map((i) => (
          <span key={i} className="flex items-center gap-1.5">
            <Line className="w-1/2" />
            <span className={cn("ms-auto h-2 w-5 rounded-full", i ? "border" : "bg-muted-foreground/20")} />
          </span>
        ))}
      </span>
    </div>
  )
}
