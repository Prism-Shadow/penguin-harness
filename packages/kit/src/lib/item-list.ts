import * as React from "react"

/** True inside a box with `role="list"` (ItemGroup, InsetGroupContent): its Items have to be list items. */
export const ItemListContext = React.createContext(false)
