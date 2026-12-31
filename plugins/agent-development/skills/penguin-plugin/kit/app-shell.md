# App Shell

The window layout for a desktop app.

Import from `@prismshadow/penguin-kit`: `AppShell`, `AppShellBody`, `AppShellHeader`, `AppShellSkipLink`, `AppShellSurface`.

## Props

- **AppShell** `variant?: "flat" | "panes" | "sheet"`
- **AppShellSkipLink** `target: string`
- **AppShellSurface** `whole?: boolean`

## Usage

```tsx
import {
  AppShell,
  AppShellBody,
  AppShellHeader,
  AppShellSkipLink,
  Sidebar,
  SidebarContent,
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
  TitleBar,
  TitleBarTitle,
} from "@prismshadow/penguin-kit"

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <SidebarProvider>
      <AppShell>
        <AppShellSkipLink target="main" />
        <TitleBar platform="mac">
          <SidebarTrigger />
          <TitleBarTitle>PenguinHarness</TitleBarTitle>
        </TitleBar>
        <AppShellBody>
          <Sidebar collapsible="icon">
            <SidebarContent />
          </Sidebar>
          <SidebarInset id="main" tabIndex={-1}>
            <AppShellHeader>Sessions</AppShellHeader>
            {children}
          </SidebarInset>
        </AppShellBody>
      </AppShell>
    </SidebarProvider>
  )
}
```

## Composition

`SidebarProvider` goes outside the shell, so a `SidebarTrigger` on the title bar reaches the sidebar.

```text
SidebarProvider
└── AppShell
    ├── AppShellSkipLink
    ├── TitleBar
    └── AppShellBody
        ├── Sidebar
        │   └── SidebarResizeHandle
        ├── SidebarInset (its main column: id, tabIndex={-1})
        │   ├── AppShellHeader
        │   └── page
        └── Dock
```
