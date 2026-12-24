import { useState } from "react"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  Field,
  FieldLabel,
} from "@prismshadow/penguin-kit"

type Customer = { id: string; name: string }

/** One customer of many, found by typing. The value is the whole object, or null. */
export function CustomerField({ customers }: { customers: Customer[] }) {
  const [customer, setCustomer] = useState<Customer | null>(null)
  return (
    <Field>
      <FieldLabel htmlFor="customer">Customer</FieldLabel>
      <Combobox
        items={customers}
        value={customer}
        onValueChange={setCustomer}
        itemToStringLabel={(one) => one.name}
        isItemEqualToValue={(one, other) => one.id === other.id}
      >
        <ComboboxInput id="customer" placeholder="Search customers" />
        <ComboboxContent>
          <ComboboxEmpty>No customer matches</ComboboxEmpty>
          <ComboboxList>
            {(one: Customer) => (
              <ComboboxItem key={one.id} value={one}>
                {one.name}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </Field>
  )
}
