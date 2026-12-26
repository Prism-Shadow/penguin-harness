import { Typography } from "@prismshadow/penguin-kit"

export function TypographyList() {
  return (
    <Typography>
      <ul>
        <li>Reading files: allowed</li>
        <li>Running commands: asks once per session</li>
        <li>Pushing to main: always asks</li>
      </ul>
    </Typography>
  )
}
