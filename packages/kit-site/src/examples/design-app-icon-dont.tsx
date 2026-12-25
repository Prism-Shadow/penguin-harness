"use client"

import { BoxIcon, NotebookIcon, SparklesIcon } from "lucide-react"

import { AppRow } from "../site/app-row"

/** The same three apps, drawn for their names or for “an app”. */
const apps = [
  { name: "Expense log", icon: NotebookIcon, hue: "green" },
  { name: "Release calendar", icon: SparklesIcon, hue: "red" },
  { name: "Citation check", icon: BoxIcon, hue: "purple" },
] as const

export function DesignAppIconDont() {
  return <AppRow apps={apps} />
}
