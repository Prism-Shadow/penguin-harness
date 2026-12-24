import { CreateMenu } from "@prismshadow/penguin-kit"

export default function CreateMenuDemo() {
  return (
    <CreateMenu
      label="New agent"
      align="center"
      ways={[
        {
          key: "ai",
          title: "Have AI write it",
          hint: "Say what it is for",
          hotkey: "a",
          onSelect: () => {},
        },
        {
          key: "form",
          title: "Fill in a form",
          hint: "Name, description and plugins",
          hotkey: "n",
          onSelect: () => {},
        },
        {
          key: "import",
          title: "Import a file",
          hint: "An agent exported elsewhere",
          hotkey: "u",
          onSelect: () => {},
        },
      ]}
    />
  )
}
