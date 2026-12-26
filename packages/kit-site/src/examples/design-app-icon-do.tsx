"use client"

import { CalendarDaysIcon, QuoteIcon, ReceiptIcon } from "lucide-react"

import { AppRow } from "../site/app-row"

/** Three apps, each drawn for what it does. */
const apps = [
  { name: "Expense log", icon: ReceiptIcon, hue: "green" },
  { name: "Release calendar", icon: CalendarDaysIcon, hue: "red" },
  { name: "Citation check", icon: QuoteIcon, hue: "purple" },
] as const

export function DesignAppIconDo() {
  return <AppRow apps={apps} />
}
