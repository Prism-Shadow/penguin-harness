# Confirmation

Asks a person to allow or deny a tool call.

Import from `@prismshadow/penguin-kit`: `Confirmation`, `ConfirmationCaption`, `ConfirmationTitle`, `ConfirmationDescription`, `ConfirmationWarning`, `ConfirmationRequest`, `ConfirmationAccepted`, `ConfirmationRejected`, `ConfirmationActions`, `ConfirmationAction`, `ConfirmationScope`, `ConfirmationScopeItem`, `ConfirmationQueue`, `ConfirmationQueueNext`.

## Props

- **Confirmation** `state?`, `approval?: ConfirmationApproval`, `shortcutsLive?: boolean`
- **ConfirmationAction** `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `focusableWhenDisabled?: boolean`, `unchanged?: boolean`, `onClick?: (event: MouseEvent<HTMLButtonElement, MouseEvent>) => unknown`, `decision?: "allow" | "deny"`, `shortcut?: readonly string[]`
- **ConfirmationScope** `disabled?: boolean`, `readOnly?: boolean`, `required?: boolean`, `name?: string`, `form?: string`, `value?: any`, `defaultValue?: any`, `onValueChange?`, `inputRef?`
- **ConfirmationScopeItem** `value: string`, `disabled?: boolean`, `description?`
- **ConfirmationQueueNext** `focusableWhenDisabled?: boolean`, `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `unchanged?: boolean`

## Usage

```tsx
import {
  Confirmation,
  ConfirmationAccepted,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationRejected,
  ConfirmationRequest,
  ConfirmationScope,
  ConfirmationScopeItem,
  ConfirmationTitle,
  CodeBlock,
  CodeBlockContent,
} from "@prismshadow/penguin-kit"
```

```tsx
<Confirmation state="approval-requested">
  <ConfirmationTitle>Allow the agent to run this command?</ConfirmationTitle>
  <ConfirmationRequest>
    <CodeBlock size="sm">
      <CodeBlockContent wrap>git push origin fix/session-list</CodeBlockContent>
    </CodeBlock>
  </ConfirmationRequest>
  <ConfirmationAccepted>You allowed this command</ConfirmationAccepted>
  <ConfirmationRejected>You denied this command</ConfirmationRejected>
  <ConfirmationScope defaultValue="once">
    <ConfirmationScopeItem value="once">Only this time</ConfirmationScopeItem>
    <ConfirmationScopeItem value="session">For this session</ConfirmationScopeItem>
  </ConfirmationScope>
  <ConfirmationActions>
    <ConfirmationAction decision="deny" onClick={() => console.log("deny")}>
      Deny
    </ConfirmationAction>
    <ConfirmationAction decision="allow" onClick={() => console.log("allow")}>
      Allow
    </ConfirmationAction>
  </ConfirmationActions>
</Confirmation>
```

## Composition

```text
Confirmation
├── ConfirmationCaption
├── ConfirmationTitle
├── ConfirmationDescription
├── ConfirmationWarning
├── ConfirmationRequest
├── ConfirmationScope
│   └── ConfirmationScopeItem
├── ConfirmationAccepted
├── ConfirmationRejected
└── ConfirmationActions
    └── ConfirmationAction

ConfirmationQueue
├── Confirmation (any number, anywhere inside)
└── ConfirmationQueueNext
```

## A whole example

```tsx
import {
  Confirmation,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationRequest,
  ConfirmationTitle,
  ConfirmationWarning,
  Diff,
  DiffContent,
} from "@prismshadow/penguin-kit"

export function ConfirmationWarningExample() {
  return (
    <Confirmation state="approval-requested" className="max-w-lg">
      <ConfirmationTitle>
        Edit <code>release-plan.md</code>?
      </ConfirmationTitle>
      <ConfirmationWarning>This path is outside the workspace</ConfirmationWarning>
      <ConfirmationRequest>
        <Diff
          before="- Release on Thursday"
          after="- Release on Thursday morning"
          exact
          context={Infinity}
        >
          <DiffContent wrap />
        </Diff>
      </ConfirmationRequest>
      <ConfirmationActions>
        <ConfirmationAction decision="deny" shortcut={["⌃", "⌘", "N"]}>
          Deny
        </ConfirmationAction>
        <ConfirmationAction decision="allow" shortcut={["⌃", "⌘", "Y"]}>
          Allow once
        </ConfirmationAction>
      </ConfirmationActions>
    </Confirmation>
  )
}
```
