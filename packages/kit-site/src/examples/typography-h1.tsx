import { versions } from "../blocks/demo-data"

export function TypographyH1() {
  return (
    <h1 className="scroll-m-20 text-center text-4xl font-semibold tracking-tight text-balance break-keep wrap-break-word">
      {`PenguinHarness ${versions.nextRelease}: approvals you can read`}
    </h1>
  )
}
