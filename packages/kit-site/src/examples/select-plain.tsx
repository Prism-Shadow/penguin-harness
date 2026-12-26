import {
  InsetGroup,
  InsetGroupContent,
  Item,
  ItemActions,
  ItemContent,
  ItemTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@prismshadow/penguin-kit"

const themes = [
  { label: "Match the system", value: "system" },
  { label: "Light", value: "light" },
  { label: "Dark", value: "dark" },
]

export function SelectPlain() {
  return (
    <InsetGroup className="w-full max-w-md">
      <InsetGroupContent>
        <Item>
          <ItemContent>
            <ItemTitle id="select-plain-theme">Theme</ItemTitle>
          </ItemContent>
          <ItemActions>
            <Select items={themes} defaultValue="system">
              <SelectTrigger variant="plain" aria-labelledby="select-plain-theme">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {themes.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </ItemActions>
        </Item>
      </InsetGroupContent>
    </InsetGroup>
  )
}
