import {
  NativeSelect,
  NativeSelectOption,
} from "@prismshadow/penguin-kit"

export function NativeSelectInvalid() {
  return (
    <NativeSelect aria-label="Role" aria-invalid="true">
      <NativeSelectOption value="">Error state</NativeSelectOption>
      <NativeSelectOption value="apple">Apple</NativeSelectOption>
      <NativeSelectOption value="banana">Banana</NativeSelectOption>
      <NativeSelectOption value="blueberry">Blueberry</NativeSelectOption>
    </NativeSelect>
  )
}
