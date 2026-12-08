# Component inventory

The kit covers the **union** of three sets:

- **S**: shadcn/ui on Base UI (`apps/v4/registry/bases/base/ui` at shadcn-ui/ui `c666d3c`, 2026-12-08): 66 components, including its new AI components.
- **L**: LobeHub UI v6.29.6 (lobehub/lobe-ui `e7df0e2`, 2026-12-08): about 120 root components plus the `chat`, `mdx`, `dashboard`, `mobile` and `awesome` subpaths.
- **P**: what PenguinHarness has today and neither library has (`packages/ui/src/components` on main `45fd5b8a7`).

"Union" is a union of **capabilities**, not of names. When two sources ship the same thing under different names, the kit keeps one component under the shadcn/ui name (see api-spec.md, rule 1) and lists the others in the *Also covers* column.

**Tier 1** is the core every screen needs. **Tier 2** is the rest of the general-purpose kit. **Tier 3** is surface-specific (landing, a2ui cards) and comes last. Lobe infrastructure that is not a component (`ConfigProvider`, `MotionProvider`, `FontLoader`, `Freeze`, `Meta`, `FocusScope`, `GlobalFocusRing`) becomes `KitProvider` and the global stylesheet, not components.

Layout helpers (`Flex`, `Grid`, Lobe `Layout`) are not components: agents write Tailwind (`flex`, `grid`, `gap-*`) directly, which is what they already know.

## Actions

| Component | Src | Tier | Also covers |
|---|---|---|---|
| Button | S L P | 1 | L ActionIcon (`size="icon"` + Tooltip), L DownloadButton, P TextAction |
| ButtonGroup | S L | 1 | L ActionIconGroup |
| Toggle | S | 1 | |
| ToggleGroup | S L | 1 | |
| CopyButton | L P | 1 | |
| Kbd | S L P | 1 | L Hotkey |

## Forms

| Component | Src | Tier | Also covers |
|---|---|---|---|
| Field | S L | 1 | L Form / FormKit layout, P PrefRow (`orientation="horizontal"`), P FieldLabel |
| Label | S | 1 | |
| Input | S L P | 1 | P PasswordInput (`type="password"` + InputGroup addon) |
| InputGroup | S | 1 | L SearchBar |
| Textarea | S P | 1 | L autosize |
| Select | S L P | 1 | |
| NativeSelect | S | 2 | |
| Combobox | S L | 1 | L AutoComplete, L ChipSelect (multiple) |
| Checkbox | S L P | 1 | |
| RadioGroup | S L P | 1 | L Radio |
| Switch | S L P | 1 | |
| Slider | S L P | 1 | |
| InputOTP | S | 2 | |
| Segmented | L P | 1 | segmented ToggleGroup look; kept because agents ask for it by name |
| TagInput | P | 2 | |
| HotkeyInput | L | 2 | |
| DatePicker | S L P | 2 | P DateTime |
| Calendar | S | 2 | |
| ColorPicker | L | 2 | L ColorSwatches |
| Rating | L | 3 | L Rate |
| FileUpload | L | 2 | L Upload, S Attachment drop zone |
| EmojiPicker | L | 3 | |

## Data display

| Component | Src | Tier | Also covers |
|---|---|---|---|
| Card | S L P | 1 | L Block, P Card |
| Item | S P | 1 | P ListRow, L List |
| Table | S L P | 1 | |
| DataTable | S L | 2 | L ProTable |
| Badge | S L P | 1 | L Tag, P Pill |
| Avatar | S L P | 1 | L GroupAvatar (`AvatarGroup`), L AgentAvatar |
| DescriptionList | L P | 1 | L Descriptions, P KeyValue |
| Stat | L P | 2 | L Statistic, L StatCard, P StatTile |
| Typography | S L | 1 | L Text |
| Empty | S L P | 1 | L Result |
| Skeleton | S L P | 1 | |
| Tree | L P | 2 | P FileTree |
| Timeline | P | 2 | L Agenda, P TimelineLane |
| AnimatedNumber | L | 2 | |
| ElapsedTime | L | 2 | |
| EntityCard | L P | 2 | L ProfileCard, L GuideCard |
| FileIcon | L | 2 | L FileTypeIcon, L MaterialFileTypeIcon, L Favicon |
| QRCode | L | 3 | |
| Image | L | 2 | L Img, L ImageGrid, L ImageSelect, L ImageGallery, P Lightbox |
| Video | L | 3 | L VideoEmbed |
| Chart | S P | 2 | P cartesian / pie / scatter / ring / gauge / sparkline / usage-bar |

## Feedback

| Component | Src | Tier | Also covers |
|---|---|---|---|
| Alert | S L P | 1 | P Notice, mdx Callout |
| Progress | S L P | 1 | P UsageBar |
| Spinner | S L P | 1 | L Spin, L LoadingDots |
| Toast | S L P | 1 | P Toaster (Sonner-style API) |

## Overlays

| Component | Src | Tier | Also covers |
|---|---|---|---|
| Dialog | S L P | 1 | L Modal, P Modal |
| AlertDialog | S P | 1 | P ConfirmModal, L confirmModal |
| Sheet | S L P | 1 | L FloatingSheet, P Drawer (side panel) |
| Drawer | S L | 2 | bottom drawer |
| Popover | S L | 1 | P InfoPopover |
| HoverCard | S P | 2 | P HoverDisclosure |
| Tooltip | S L P | 1 | |
| DropdownMenu | S L P | 1 | P Dropdown, P Menu |
| ContextMenu | S L P | 1 | |
| Menubar | S | 2 | desktop app menu on Windows and Linux |
| Command | S P | 1 | P CommandPalette, L EditorSlashMenu |
| FloatingPanel | L | 3 | |

## Navigation and layout

| Component | Src | Tier | Also covers |
|---|---|---|---|
| Tabs | S L P | 1 | P DockTabs |
| Accordion | S L | 1 | |
| Collapsible | S L P | 1 | P Fold, P CollapsibleSection |
| Breadcrumb | S L P | 1 | |
| Pagination | S L | 2 | |
| NavigationMenu | S | 2 | |
| Sidebar | S L P | 1 | L SideNav, L DraggableSideNav, P Rail, P NavList, P SidebarFrame |
| Resizable | S L P | 1 | L DraggablePanel, P ResizeHandle |
| ScrollArea | S L | 1 | L ScrollShadow, L MaskShadow, L ProgressiveBlur |
| Separator | S L | 1 | L Divider |
| AspectRatio | S | 2 | |
| Carousel | S L | 3 | |
| Stepper | L P | 2 | L Steps, mdx Steps |
| Toc | L | 2 | L Anchor |
| SortableList | L | 2 | |
| Direction | S | 2 | RTL provider |

## Content

| Component | Src | Tier | Also covers |
|---|---|---|---|
| CodeBlock | S L P | 1 | L Highlighter, L Snippet |
| Diff | L P | 1 | L CodeDiff, L DiffStat, P DiffViewer |
| CodeEditor | L P | 2 | P WorkspaceFileEditor (the editing surface) |
| Markdown | L P | 1 | P MarkdownReader, P Prose |
| Mermaid | L P | 2 | |
| MathFormula | L P | 2 | |
| HtmlPreview | L | 2 | |
| LogView | P | 1 | S Terminal anatomy |
| EditableText | L | 2 | |
| Citation | L | 2 | |
| FileTree (docs) | mdx | 2 | covered by Tree |

## Chat and agent

shadcn/ui's AI components and the AI SDK Elements anatomy are the reference for the part names. Our current chat components are the capability floor.

| Component | Src | Tier | Also covers |
|---|---|---|---|
| MessageScroller | S L | 1 | L ChatList, L BackBottom (`MessageScrollerToBottom`), S Conversation |
| Message | S L P | 1 | L ChatItem, L EditableMessage, P MessageBubble, P ChannelBubble |
| Bubble | S L | 1 | |
| PromptInput | L P | 1 | L ChatInputArea, L MessageInput, P Composer |
| Attachment | S P | 1 | |
| Reasoning | P | 1 | P ThinkingBlock |
| Tool | P | 1 | P ToolCallCard |
| Confirmation | P | 1 | P ApprovalBlock |
| Trace | S | 1 | |
| Plan | P | 2 | |
| Questionnaire | S | 2 | a2ui choice and form |
| Marker | S | 2 | |
| Suggestions | L | 2 | L FollowUp |
| ContextUsage | L P | 1 | L TokenTag, P ContextRing |
| ModelSelect | P | 1 | |
| SubagentChip | P | 2 | |
| ChatHeader | L | 2 | |

## App shell (desktop and web)

| Component | Src | Tier | Also covers |
|---|---|---|---|
| AppShell | L P | 1 | L dashboard ConsoleShell, L Header, P AppWindow |
| TitleBar | P | 1 | P WindowBand (drag region, window controls) |
| PageHeader | L | 1 | L dashboard PageHeader / PageTabs / PageToolbar |
| Launcher | P | 2 | |
| FloatingBall | P | 3 | |

## Blocks (site only, composed from components)

shadcn/ui's Blocks and Lobe's `dashboard` and `awesome` subpaths become site **blocks**, not kit components: auth, settings page, console with metrics strip, filter sidebar, session list, chat screen, landing hero, bento grid, feature grid, logo marquee. Blocks are where the kit is proven on whole screens.

## a2ui cards (tier 3)

Lobe's agent-output cards (WeatherCard, ReceiptCard, RecipeCard, EventCard, ComparisonTable) and our a2ui blocks (choice, form, steps, callout, chart, metrics, weather, clock, countdown, resources) become one `a2ui` subpath built from kit components. The a2ui grammar in `packages/a2ui` stays as it is; only the renderer is rewritten.

## Count

| Tier | Components |
|---|---|
| 1 | 65 |
| 2 | 42 |
| 3 | 7 |
