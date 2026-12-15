import { PlusIcon, SearchIcon } from "lucide-react"

import {
  Button,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@prismshadow/penguin-kit"

const machines = [
  { label: "This Mac", value: "local" },
  { label: "build-box-02", value: "build-box-02" },
]

// One size per row: search, select and button share a height, a radius and a text size. In a
// narrow row the search takes a line of its own, so it never shrinks below what it needs to show.
function Toolbar({ size }: { size: "sm" | "default" }) {
  return (
    <div className="@container flex w-full flex-wrap items-center gap-2">
      <InputGroup size={size} className="min-w-40 flex-1 basis-full @md:basis-40">
        <InputGroupAddon>
          <SearchIcon />
        </InputGroupAddon>
        <InputGroupInput type="search" placeholder="Search sessions…" aria-label="Search" />
      </InputGroup>
      <Select items={machines} defaultValue="local">
        <SelectTrigger size={size} aria-label="Machine">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {machines.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button size={size}>
        <PlusIcon data-icon="inline-start" />
        New session
      </Button>
    </div>
  )
}

export default function InputGroupToolbar() {
  return (
    <div className="grid w-full max-w-lg gap-6">
      <Toolbar size="sm" />
      <Toolbar size="default" />
    </div>
  )
}
