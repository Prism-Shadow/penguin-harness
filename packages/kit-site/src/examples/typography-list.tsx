export function TypographyList() {
  return (
    <ul className="my-6 ml-6 list-disc [&>li]:mt-2">
      <li>Reading files: allowed</li>
      <li>Running commands: asks once per session</li>
      <li>Pushing to main: always asks</li>
    </ul>
  )
}
