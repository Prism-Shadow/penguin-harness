"use client"

import { Button, Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@prismshadow/penguin-kit"

/** Chinese copy as the kit writes it: spaced from Latin and digits, full-width punctuation, 「」, 你, no 。 on a title or button. */
export function DesignWritingChinese() {
  return (
    <Card size="sm" lang="zh-CN" className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>清理旧会话</CardTitle>
        <CardDescription>你有 3 个 Agent 会话从 6 月 2 日起没有运行过。点「归档」把它们移出列表，随时可以恢复。</CardDescription>
      </CardHeader>
      <CardFooter className="justify-end">
        <Button size="sm">归档</Button>
      </CardFooter>
    </Card>
  )
}
