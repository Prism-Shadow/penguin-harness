"use client"

import { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible"
import { part, slotted } from "../lib/part"

const Collapsible = slotted<CollapsiblePrimitive.Root.Props>(CollapsiblePrimitive.Root, "collapsible")
const CollapsibleTrigger = slotted<CollapsiblePrimitive.Trigger.Props>(CollapsiblePrimitive.Trigger, "collapsible-trigger")
const CollapsibleContent = part<CollapsiblePrimitive.Panel.Props>(CollapsiblePrimitive.Panel, "pk-collapsible-content")

export { Collapsible, CollapsibleTrigger, CollapsibleContent }
