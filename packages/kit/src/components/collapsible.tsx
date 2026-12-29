"use client"

import { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible"
import { part, slotted, type Of } from "../lib/part"

const Collapsible: Of<CollapsiblePrimitive.Root.Props> = slotted(CollapsiblePrimitive.Root, "collapsible")
const CollapsibleTrigger: Of<CollapsiblePrimitive.Trigger.Props> = slotted(CollapsiblePrimitive.Trigger, "collapsible-trigger")
const CollapsibleContent: Of<CollapsiblePrimitive.Panel.Props> = part(CollapsiblePrimitive.Panel, "pk-collapsible-content")

export { Collapsible, CollapsibleTrigger, CollapsibleContent }
