import { BotIcon, FileDiffIcon, FilePenIcon, FileXIcon, GitCommitHorizontalIcon, Undo2Icon } from "lucide-react"
import {
  Avatar,
  AvatarFallback,
  AvatarGroup,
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

import { tokenRefresh } from "../../blocks/demo-data"
import { Line, Pin } from "../pattern-art"
import { AgentSays, C, Pane, UserSays, useT } from "./common"

/* Who did what: the agent's name on its reply, what it is doing now, who changed each file, and
   the commit trailer. */

/** demo-data's three files: the agent changed all of them, and the person client.ts as well. */
const files = tokenRefresh.files

function FilesByWho({ marked = true, pin = false }: { marked?: boolean; pin?: boolean }) {
  const t = useT()
  return (
    <div className="relative w-full">
      <Changes className="w-full">
        <ChangesHeader>
          <FileDiffIcon />
          <ChangesTitle>{t(`${files.length} files changed`, `改动了 ${files.length} 个文件`)}</ChangesTitle>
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
                  <Badge variant="secondary">Agent</Badge>
                  {f.by === "both" ? <Badge variant="outline">{t("You", "你")}</Badge> : null}
                </span>
              ) : null}
              <ChangesStat additions={f.added} deletions={f.removed} className="max-sm:hidden" />
            </ChangesItem>
          ))}
        </ChangesList>
      </Changes>
      {pin ? <Pin n={3} className="top-1/2 -left-8 -translate-y-1/2" /> : null}
    </div>
  )
}

/** What unmarked files lead to: "Undo agent changes" can't tell the person's edit from the
 *  agent's, so it reverts all three, the person's own change to client.ts with them. */
function FilesUndoneTogether() {
  const t = useT()
  return (
    <div className="flex w-full flex-col gap-3 text-sm">
      <Changes className="w-full">
        <ChangesHeader>
          <Undo2Icon />
          <ChangesTitle>{t(`Undid ${files.length} files`, `撤销了 ${files.length} 个文件`)}</ChangesTitle>
        </ChangesHeader>
        <ChangesList>
          {files.map((f) => (
            <ChangesItem key={f.path}>
              <ChangesItemIcon>
                <FileXIcon />
              </ChangesItemIcon>
              <ChangesPath path={f.path} className="text-muted-foreground line-through" />
            </ChangesItem>
          ))}
        </ChangesList>
      </Changes>
      <UserSays>
        {t("My own change to ", "我自己对 ")}
        <C>client.ts</C>
        {t(" is gone too.", " 的改动也没了。")}
      </UserSays>
    </div>
  )
}

/** The commit message, in the kit's CodeBlock under a header naming the commit. */
function Commit({ className }: { className?: string }) {
  const message = "Fix token refresh before expiry\n\nCo-authored-by: Fixer (Claude Opus 5.5) <agent@penguin.ooo>"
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

/** The commit as the repository's history shows it later. With the trailer, the agent is named
 *  beside the person; without it the commit is the person's alone, and so is the question a
 *  reviewer asks about it. */
function CommitInHistory({ trailer = true }: { trailer?: boolean }) {
  const t = useT()
  return (
    <div className="flex w-full flex-col gap-3 text-sm">
      <Pane className="flex flex-col gap-1.5 px-3 py-2.5 text-sm">
        <span className="font-medium">Fix token refresh before expiry</span>
        <span className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <AvatarGroup>
            <Avatar size="sm">
              <AvatarFallback>M</AvatarFallback>
            </Avatar>
            {trailer ? (
              <Avatar size="sm">
                <AvatarFallback>
                  <BotIcon aria-hidden="true" className="size-3" />
                </AvatarFallback>
              </Avatar>
            ) : null}
          </AvatarGroup>
          <span className="break-keep">
            {trailer ? t("Mia and Fixer (Claude Opus 5.5) committed", "Mia 与 Fixer（Claude Opus 5.5）提交") : t("Mia committed", "Mia 提交")}
          </span>
          <code className="font-mono" lang="en">
            a3f9c21
          </code>
        </span>
      </Pane>
      {trailer ? null : (
        <Pane className="flex flex-col gap-1 px-3 py-2.5 text-sm">
          <span className="text-muted-foreground text-xs">{t("Review comment", "评审意见")}</span>
          <span className="break-keep text-pretty">
            {t("Mia, why did you move the refresh 30 seconds earlier?", "Mia，你为什么把刷新提前了 30 秒？")}
          </span>
        </Pane>
      )}
    </div>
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
  "provenance-commit-trailer": () => <CommitInHistory />,
  "provenance-commit-bare": () => <CommitInHistory trailer={false} />,
  "provenance-files-marked": () => <FilesByWho />,
  "provenance-files-unmarked": () => <FilesUndoneTogether />,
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
