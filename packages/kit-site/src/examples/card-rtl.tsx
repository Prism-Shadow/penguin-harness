"use client"

import * as React from "react"

import {
  Button,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  DirectionProvider,
  Input,
  Label,
  ToggleGroup,
  ToggleGroupItem,
} from "@prismshadow/penguin-kit"

import { machines } from "../blocks/demo-data"

const copy = {
  ar: {
    language: "العربية",
    title: "ربط جهاز",
    description: "يشغّل الوكلاء الأوامر على هذا الجهاز بعد موافقتك.",
    guide: "عرض الدليل",
    name: "اسم الجهاز",
    address: "العنوان",
    connect: "ربط",
    cancel: "إلغاء",
  },
  he: {
    language: "עברית",
    title: "חיבור מכונה",
    description: "סוכנים מריצים פקודות במכונה הזו לאחר אישורך.",
    guide: "למדריך",
    name: "שם המכונה",
    address: "כתובת",
    connect: "חיבור",
    cancel: "ביטול",
  },
} as const

type Language = keyof typeof copy

export default function CardRtl() {
  const [language, setLanguage] = React.useState<Language>("ar")
  const t = copy[language]

  return (
    <DirectionProvider direction="rtl">
      <div dir="rtl" lang={language} className="flex w-full max-w-sm flex-col gap-4">
        <ToggleGroup
          aria-label="Language"
          variant="outline"
          size="sm"
          className="self-start"
          value={[language]}
          onValueChange={(value) => {
            const next = value[0]
            if (next === "ar" || next === "he") setLanguage(next)
          }}
        >
          {(Object.keys(copy) as Language[]).map((key) => (
            <ToggleGroupItem key={key} value={key} lang={key}>
              {copy[key].language}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <Card className="w-full">
          <CardHeader>
            <CardTitle>{t.title}</CardTitle>
            <CardDescription>{t.description}</CardDescription>
            <CardAction>
              <Button variant="link">{t.guide}</Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            <form className="flex flex-col gap-6">
              <div className="grid gap-2">
                <Label htmlFor="rtl-machine-name">{t.name}</Label>
                <Input id="rtl-machine-name" defaultValue={machines.buildBox.name} dir="ltr" className="text-end" />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="rtl-machine-address">{t.address}</Label>
                <Input
                  id="rtl-machine-address"
                  defaultValue={machines.buildBox.address}
                  dir="ltr"
                  className="text-end"
                />
              </div>
            </form>
          </CardContent>
          <CardFooter className="gap-2">
            <Button>{t.connect}</Button>
            <Button variant="outline">{t.cancel}</Button>
          </CardFooter>
        </Card>
      </div>
    </DirectionProvider>
  )
}
