import { Typography } from "@prismshadow/penguin-kit"

export function TypographyProse() {
  return (
    <Typography className="w-full max-w-xl">
      <h2>Getting started</h2>
      <p>
        Install the CLI, then run <code>penguin init</code> in your project. It writes{" "}
        <a href="#config">
          <code>.penguin/settings.json</code>
        </a>{" "}
        and asks which tools the agent may use without asking.
      </p>
      <ul>
        <li>Reading files is allowed by default.</li>
        <li>Running commands asks once per session; pushing to main always asks.</li>
      </ul>
      <blockquote>Sessions that are already running keep their old policy.</blockquote>
    </Typography>
  )
}
