import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
} from "@prismshadow/penguin-kit"

export default function InputGroupCustom() {
  return (
    <div className="grid w-full max-w-sm gap-6">
      <InputGroup>
        {/* Any control works inside InputGroup once it carries the control slot. This one grows with its content through field-sizing. */}
        <textarea
          data-slot="input-group-control"
          aria-label="Instructions for the agent"
          className="flex field-sizing-content max-h-48 min-h-16 w-full resize-none rounded-md bg-transparent px-3 py-2.5 text-base transition-[color,box-shadow] outline-none md:text-sm"
          placeholder="Describe the task. The box grows as you type."
        />
        <InputGroupAddon align="block-end">
          <InputGroupButton className="ml-auto" size="sm" variant="default">
            Start session
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </div>
  )
}
