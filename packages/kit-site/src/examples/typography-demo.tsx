import { Typography } from "@prismshadow/penguin-kit"

import { versions } from "../blocks/demo-data"

export function TypographyDemo() {
  return (
    <Typography>
      <h1>{`PenguinHarness ${versions.nextRelease}: approvals you can read`}</h1>
      <p>
        Every tool call an agent makes is checked against the project’s policy before it runs.
        This release makes that check something a person can follow.
      </p>
      <h2>What changed for approvals</h2>
      <p>
        An agent now says what a command will touch before it asks to run it, and the approval
        card shows the exact command. Policies live in the project, next to the code, as{" "}
        <a href="#">described in the guide.</a>
      </p>
      <blockquote>
        “I stopped approving commands I couldn’t read. Now every card shows me the command, and
        I say yes faster.”
      </blockquote>
      <h3>Policies per project</h3>
      <p>
        Run <code>penguin init</code> and the project gets a policy with three levels:
      </p>
      <ul>
        <li>Reading files: allowed</li>
        <li>Running commands: asks once per session</li>
        <li>Pushing to main: always asks</li>
      </ul>
      <h3>Sessions keep their policy</h3>
      <p>
        A session that is already running keeps the policy it started with. Change the file,
        and the next session picks the change up; nothing an agent is halfway through changes
        under it.
      </p>
      <table>
        <thead>
          <tr>
            <th>Tool</th>
            <th>Default policy</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Read files</td>
            <td>Allow</td>
          </tr>
          <tr>
            <td>Run commands</td>
            <td>Ask once per session</td>
          </tr>
          <tr>
            <td>Push to main</td>
            <td>Always ask</td>
          </tr>
        </tbody>
      </table>
      <p>
        Upgrading needs nothing from you: existing projects get the defaults above the first
        time a session starts.
      </p>
    </Typography>
  )
}
