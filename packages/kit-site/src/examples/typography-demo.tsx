import { versions } from "../blocks/demo-data"

export function TypographyDemo() {
  return (
    <div>
      <h1 className="scroll-m-20 text-4xl font-semibold tracking-tight text-balance break-keep wrap-break-word">
        {`PenguinHarness ${versions.nextRelease}: approvals you can read`}
      </h1>
      <p className="text-xl leading-7 text-muted-foreground [&:not(:first-child)]:mt-6">
        Every tool call an agent makes is checked against the project’s policy before it runs.
        This release makes that check something a person can follow.
      </p>
      <h2 className="mt-10 scroll-m-20 border-b pb-2 text-3xl font-semibold tracking-tight transition-colors first:mt-0">
        What changed for approvals
      </h2>
      <p className="leading-7 [&:not(:first-child)]:mt-6">
        An agent now says what a command will touch before it asks to run it, and the approval
        card shows the exact command. Policies live in the project, next to the code, as <a
          href="#"
          className="rounded-xs font-medium text-primary underline underline-offset-4 outline-none transition-colors duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast) focus-visible:bg-ring/15 focus-visible:decoration-ring focus-visible:decoration-2"
        >
          described in the guide.
        </a>
      </p>
      {/* Chinese has no italic; the browser would slant the glyphs. */}
      <blockquote className="mt-6 border-l-2 pl-6 italic [&:lang(zh)]:not-italic">
        “I stopped approving commands I couldn’t read. Now every card shows me the command, and
        I say yes faster.”
      </blockquote>
      <h3 className="mt-8 scroll-m-20 text-2xl font-semibold tracking-tight">
        Policies per project
      </h3>
      <p className="leading-7 [&:not(:first-child)]:mt-6">
        Run{" "}
        <code className="relative rounded bg-muted px-[0.3rem] py-[0.2rem] font-mono text-sm font-semibold">
          penguin init
        </code>{" "}
        and the project gets a policy with three levels:
      </p>
      <ul className="my-6 ml-6 list-disc [&>li]:mt-2">
        <li>Reading files: allowed</li>
        <li>Running commands: asks once per session</li>
        <li>Pushing to main: always asks</li>
      </ul>
      <h3 className="mt-8 scroll-m-20 text-2xl font-semibold tracking-tight">
        Sessions keep their policy
      </h3>
      <p className="leading-7 [&:not(:first-child)]:mt-6">
        A session that is already running keeps the policy it started with. Change the file,
        and the next session picks the change up; nothing an agent is halfway through changes
        under it.
      </p>
      <div className="my-6 w-full overflow-y-auto">
        <table className="w-full">
          <thead>
            <tr className="m-0 border-t p-0 even:bg-muted">
              <th className="border px-4 py-2 text-left font-bold [&[align=center]]:text-center [&[align=right]]:text-right">
                Tool
              </th>
              <th className="border px-4 py-2 text-left font-bold [&[align=center]]:text-center [&[align=right]]:text-right">
                Default policy
              </th>
            </tr>
          </thead>
          <tbody>
            <tr className="m-0 border-t p-0 even:bg-muted">
              <td className="border px-4 py-2 text-left [&[align=center]]:text-center [&[align=right]]:text-right">
                Read files
              </td>
              <td className="border px-4 py-2 text-left [&[align=center]]:text-center [&[align=right]]:text-right">
                Allow
              </td>
            </tr>
            <tr className="m-0 border-t p-0 even:bg-muted">
              <td className="border px-4 py-2 text-left [&[align=center]]:text-center [&[align=right]]:text-right">
                Run commands
              </td>
              <td className="border px-4 py-2 text-left [&[align=center]]:text-center [&[align=right]]:text-right">
                Ask once per session
              </td>
            </tr>
            <tr className="m-0 border-t p-0 even:bg-muted">
              <td className="border px-4 py-2 text-left [&[align=center]]:text-center [&[align=right]]:text-right">
                Push to main
              </td>
              <td className="border px-4 py-2 text-left [&[align=center]]:text-center [&[align=right]]:text-right">
                Always ask
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="leading-7 [&:not(:first-child)]:mt-6">
        Upgrading needs nothing from you: existing projects get the defaults above the first
        time a session starts.
      </p>
    </div>
  )
}
