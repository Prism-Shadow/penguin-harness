import { Diff, DiffContent } from "@prismshadow/penguin-kit"

const before = `The agent can run any command in the workspace without asking, as long as the command does not touch files outside the project directory.`
const after = `The agent asks before it runs a command in the workspace, unless the command is on the allow list in the project config and does not touch files outside the project directory.`

export function DiffWrap() {
  return (
    <Diff before={before} after={after} className="w-full max-w-md">
      <DiffContent wrap />
    </Diff>
  )
}
