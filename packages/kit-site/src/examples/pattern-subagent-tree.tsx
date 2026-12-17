"use client"

import * as React from "react"
import { DatabaseIcon, SearchIcon, WrenchIcon } from "lucide-react"

import {
  AgentAvatar,
  Confirmation,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationRequest,
  ConfirmationTitle,
  CodeBlock,
  CodeBlockContent,
  rollupSubagentStatus,
  SubagentChipAvatar,
  SubagentChipName,
  SubagentChipTag,
  SubagentTree,
  SubagentTreeItem,
  SubagentTreeMeta,
  SubagentTreeRow,
  TreeGroup,
  type SubagentStatus,
} from "@prismshadow/penguin-kit"

// The Migrator waits for an approval. Its status rolls up to the Fixer and the Lead, so the
// collapsed rows still show it, and the approval names the agent that asks.
export function PatternSubagentTree() {
  const [migrator, setMigrator] = React.useState<SubagentStatus>("waiting")
  const fixer = rollupSubagentStatus(["running", migrator])
  return (
    <div className="flex w-full max-w-md flex-col gap-4">
      <SubagentTree defaultExpanded={["lead"]} className="rounded-xl border bg-card p-2">
        <SubagentTreeItem value="lead" status={rollupSubagentStatus(["done", fixer])}>
          <SubagentTreeRow>
            <SubagentChipAvatar>
              <AgentAvatar id="agent_lead" size="sm" />
            </SubagentChipAvatar>
            <SubagentChipName>Lead</SubagentChipName>
            <SubagentTreeMeta>$0.20</SubagentTreeMeta>
          </SubagentTreeRow>
          <TreeGroup>
            <SubagentTreeItem value="researcher" status="done">
              <SubagentTreeRow>
                <SubagentChipAvatar>
                  <SearchIcon />
                </SubagentChipAvatar>
                <SubagentChipName>Researcher</SubagentChipName>
                <SubagentChipTag>a3f9</SubagentChipTag>
                <SubagentTreeMeta>$0.31</SubagentTreeMeta>
              </SubagentTreeRow>
            </SubagentTreeItem>
            <SubagentTreeItem value="fixer" status={fixer}>
              <SubagentTreeRow>
                <SubagentChipAvatar>
                  <WrenchIcon />
                </SubagentChipAvatar>
                <SubagentChipName>Fixer</SubagentChipName>
                <SubagentChipTag>7c21</SubagentChipTag>
                <SubagentTreeMeta>$0.98</SubagentTreeMeta>
              </SubagentTreeRow>
              <TreeGroup>
                <SubagentTreeItem value="migrator" status={migrator}>
                  <SubagentTreeRow>
                    <SubagentChipAvatar>
                      <DatabaseIcon />
                    </SubagentChipAvatar>
                    <SubagentChipName>Migrator</SubagentChipName>
                    <SubagentChipTag>b812</SubagentChipTag>
                  </SubagentTreeRow>
                </SubagentTreeItem>
              </TreeGroup>
            </SubagentTreeItem>
          </TreeGroup>
        </SubagentTreeItem>
      </SubagentTree>
      <Confirmation state={migrator === "waiting" ? "approval-requested" : "approval-responded"}>
        <ConfirmationTitle>Allow Migrator to run this command?</ConfirmationTitle>
        <ConfirmationRequest>
          <CodeBlock size="sm">
            <CodeBlockContent wrap>{'psql -c "DROP TABLE sessions_old"'}</CodeBlockContent>
          </CodeBlock>
        </ConfirmationRequest>
        <ConfirmationActions>
          <ConfirmationAction decision="deny" onClick={() => setMigrator("stopped")}>
            Deny
          </ConfirmationAction>
          <ConfirmationAction decision="allow" onClick={() => setMigrator("running")}>
            Allow once
          </ConfirmationAction>
        </ConfirmationActions>
      </Confirmation>
    </div>
  )
}
