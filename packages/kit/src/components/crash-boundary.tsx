"use client"

import * as React from "react"
import { cn } from "../lib/utils"
import { Button } from "./button"
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "./empty"

interface CrashBoundaryProps {
  children?: React.ReactNode
  resetKey?: unknown
  className?: string
  title: string
  reloadLabel: string
  onReload?: () => void
  report?: {
    label: string
    onOpen: (error: unknown, componentStack: string | null) => void
  }
}

interface CrashState {
  resetKey: unknown
  crashed: boolean
  error: unknown
  componentStack: string | null
}

/** A failed panel stays isolated until navigation gives it a new reset key. */
class CrashBoundary extends React.Component<CrashBoundaryProps, CrashState> {
  override state: CrashState = {
    resetKey: this.props.resetKey,
    crashed: false,
    error: null,
    componentStack: null,
  }

  static getDerivedStateFromError(error: unknown) {
    return { crashed: true, error }
  }

  static getDerivedStateFromProps(props: CrashBoundaryProps, state: CrashState) {
    if (Object.is(props.resetKey, state.resetKey)) return null
    return { resetKey: props.resetKey, crashed: false, error: null, componentStack: null }
  }

  override componentDidCatch(_error: unknown, info: React.ErrorInfo) {
    this.setState({ componentStack: info.componentStack ?? null })
  }

  override render() {
    const { children, className, title, reloadLabel, onReload, report } = this.props
    if (!this.state.crashed) return children
    return (
      <Empty role="alert" data-crash-notice="" className={cn("h-full min-h-24", className)}>
        <EmptyHeader>
          <EmptyTitle>{title}</EmptyTitle>
        </EmptyHeader>
        <EmptyContent className="flex-row flex-wrap justify-center">
          <Button size="sm" onClick={onReload ?? (() => window.location.reload())}>
            {reloadLabel}
          </Button>
          {report && (
            <Button
              size="sm"
              variant="outline"
              data-report-issue=""
              onClick={() => report.onOpen(this.state.error, this.state.componentStack)}
            >
              {report.label}
            </Button>
          )}
        </EmptyContent>
      </Empty>
    )
  }
}

export { CrashBoundary, type CrashBoundaryProps }
