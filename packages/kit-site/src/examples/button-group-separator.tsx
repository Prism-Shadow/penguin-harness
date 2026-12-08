import { Button } from "@prismshadow/penguin-kit"
import {
  ButtonGroup,
  ButtonGroupSeparator,
} from "@prismshadow/penguin-kit"

export default function ButtonGroupSeparatorDemo() {
  return (
    <ButtonGroup>
      <Button variant="secondary" size="sm">
        Copy
      </Button>
      <ButtonGroupSeparator />
      <Button variant="secondary" size="sm">
        Paste
      </Button>
    </ButtonGroup>
  )
}
