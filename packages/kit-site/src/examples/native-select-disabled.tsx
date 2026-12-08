import {
  NativeSelect,
  NativeSelectOption,
} from "@prismshadow/penguin-kit"

export function NativeSelectDisabled() {
  return (
    <NativeSelect aria-label="Priority" disabled>
      <NativeSelectOption value="">Disabled</NativeSelectOption>
      <NativeSelectOption value="apple">Apple</NativeSelectOption>
      <NativeSelectOption value="banana">Banana</NativeSelectOption>
      <NativeSelectOption value="blueberry">Blueberry</NativeSelectOption>
    </NativeSelect>
  )
}
