import { Typography } from "@prismshadow/penguin-kit"

export function TypographyTable() {
  return (
    <Typography>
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
    </Typography>
  )
}
