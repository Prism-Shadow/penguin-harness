# Component inventory

The kit covers the **union** of three sets:

- **S**: shadcn/ui on Base UI (`apps/v4/registry/bases/base/ui` at shadcn-ui/ui `c666d3c`, 2026-12-08): 66 components, including its new AI components.
- **L**: LobeHub UI v6.29.6 (lobehub/lobe-ui `e7df0e2`, 2026-12-08): about 120 root components plus the `chat`, `mdx`, `dashboard`, `mobile` and `awesome` subpaths.
- **P**: what PenguinHarness has today and neither library has (`packages/ui/src/components` on main `45fd5b8a7`). All 258 files there are mapped one by one in [ph-coverage.md](ph-coverage.md): each is covered by a row below, is a block, is a new row, or stays in the app (see *Stays in the app*).

"Union" is a union of **capabilities**, not of names. When two sources ship the same thing under different names, the kit keeps one component under the shadcn/ui name (see api-spec.md, rule 1) and lists the others in the *Also covers* column.

**Tier 1** is the core every screen needs. **Tier 2** is the rest of the general-purpose kit. **Tier 3** is surface-specific (landing, a2ui cards) and comes last. Lobe infrastructure that is not a component (`ConfigProvider`, `MotionProvider`, `FontLoader`, `Freeze`, `Meta`, `FocusScope`, `GlobalFocusRing`) becomes `KitProvider` and the global stylesheet, not components.

Layout helpers (`Flex`, `Grid`, Lobe `Layout`) are not components: agents write Tailwind (`flex`, `grid`, `gap-*`) directly, which is what they already know.

## Actions

| Component | Src | Tier | Also covers |
|---|---|---|---|
| Button | S L P | 1 | L ActionIcon (`size="icon"` + Tooltip), L DownloadButton, P TextAction, P IconButton, P InlineIconButton, P GlyphAction |
| ButtonGroup | S L | 1 | L ActionIconGroup |
| Toggle | S | 1 | |
| ToggleGroup | S L | 1 | P ChoiceGroup (chip form) |
| CopyButton | L P | 1 | |
| Kbd | S L P | 1 | L Hotkey, L dashboard LabelWithKey |
| Link | L P | 1 | L A, P Link (inline and standalone placements) |

## Forms

| Component | Src | Tier | Also covers |
|---|---|---|---|
| Field | S L | 1 | L Form / FormKit layout, P PrefRow (`orientation="horizontal"`), P FieldLabel, P SettingsGroup / SettingsSection, P ToggleRow (horizontal Field + Switch) |
| Label | S | 1 | |
| Input | S L P | 1 | P PasswordInput (`type="password"` + InputGroup addon) |
| InputGroup | S | 1 | L SearchBar, P SearchInput, P Input affixes (unit, currency) |
| Textarea | S P | 1 | L autosize |
| NumberInput | L P | 2 | L InputNumber, P NumberInput (Base UI NumberField; unit inside, steppers, range hint) |
| Select | S L P | 1 | P OptionMenu (items with a description line) |
| NativeSelect | S | 2 | |
| Combobox | S L | 1 | L AutoComplete, L ChipSelect (multiple), P FormPicker |
| Checkbox | S L P | 1 | |
| RadioGroup | S L P | 1 | L Radio, P ChoiceGroup (card form) |
| Switch | S L P | 1 | |
| Slider | S L P | 1 | |
| InputOTP | S | 2 | |
| Segmented | L P | 1 | segmented ToggleGroup look; kept because agents ask for it by name |
| TagInput | P | 2 | P Chip |
| HotkeyInput | L | 2 | |
| DatePicker | S L P | 2 | P DateTime: DateField, DateRangeField (`mode="range"`), DateTimeField, TimeField (`mode="time"`, time wheels) |
| Calendar | S | 2 | P MonthCalendar, P CalendarMenu (month and year menu) |
| ColorPicker | L | 2 | L ColorSwatches, P SwatchPicker |
| Rating | L | 3 | L Rate |
| FileUpload | L | 2 | L Upload, S Attachment drop zone, P HiddenFileInput, P DropOverlay |
| EmojiPicker | L | 3 | L FluentEmoji |

## Data display

| Component | Src | Tier | Also covers |
|---|---|---|---|
| Card | S L P | 1 | L Block, P Card, L dashboard Surface / PanelSurface, mdx Cards |
| Item | S P | 1 | P ListRow, L List, P FactRow (`size="sm"`), L GlideHighlight (hover highlight) |
| Table | S L P | 1 | |
| DataTable | S L | 2 | L ProTable, L dashboard TableIconActions |
| Badge | S L P | 1 | L Tag, P Pill, P Count, P BetaBadge, P UpdateDot (an empty `Badge` is the dot) |
| Avatar | S L P | 1 | L GroupAvatar (`AvatarGroup`), L AgentAvatar, P UserAvatar, P AvatarStack |
| Icon | L P | 1 | L Icon, P GlyphIcon (themed icon sets), P marks, P ImageIcon (`src`, tinted mask) |
| DescriptionList | L P | 1 | L Descriptions, P KeyValue |
| Stat | L P | 2 | L Statistic, L StatCard, P StatTile, P StatChip (inline), L dashboard MetricStrip |
| Typography | S L | 1 | L Text, P Heading / Text / InlineCode |
| ClampedText | L P | 2 | L Text `ellipsis` (line clamp), P ClampedText (clamp + Show more; `open` / `onOpenChange`) |
| Empty | S L P | 1 | L Result, P EmptyState, P LoadFailed (error form) |
| Skeleton | S L P | 1 | P Waiting (delayed region placeholder), L dashboard PageSkeleton |
| Tree | L P | 2 | P FileTree |
| Timeline | P | 2 | L Agenda, P TimelineLane, P TimelineBar |
| AnimatedNumber | L | 2 | |
| ElapsedTime | L | 2 | P LiveDuration, P CountdownText (countdown mode) |
| EntityCard | L P | 2 | L ProfileCard, L GuideCard |
| MetaLine | P | 2 | P MetaLine (a thing's short facts on one line; EntityCard and PageHeader use it) |
| FileIcon | L | 2 | L FileTypeIcon, L MaterialFileTypeIcon, L Favicon |
| QRCode | L | 3 | |
| Image | L | 2 | L Img, L ImageGrid, L ImageSelect, L ImageGallery, P Lightbox |
| Video | L | 3 | L VideoEmbed |
| Chart | S P | 2 | P cartesian (bar, hbar, line, captions, readout) / chart-frame / legend / marks / pie / scatter / ring / gauge / sparkline |

## Feedback

| Component | Src | Tier | Also covers |
|---|---|---|---|
| Alert | S L P | 1 | P Notice, P NoticeStrip, mdx Callout |
| Progress | S L P | 1 | P UsageBar, P ProgressBar, P StagedProgress, P TransferProgress, L dashboard RouteProgress |
| Spinner | S L P | 1 | L Spin, L LoadingDots, P InstallRing |
| Status | P | 1 | P Dot (`variant="dot"`), P StatusMark (glyph + word), P StatusIcon (run state), P ActivityIcon |
| Toast | S L P | 1 | P Toaster (Sonner-style API), P ProgressToasts |

## Overlays

| Component | Src | Tier | Also covers |
|---|---|---|---|
| Dialog | S L P | 1 | L Modal, P Modal, P CloseButton |
| AlertDialog | S P | 1 | P ConfirmModal, L confirmModal |
| Sheet | S L P | 1 | L FloatingSheet, P Drawer (side panel) |
| Drawer | S L | 2 | bottom drawer, P Sheet (bottom sheet with snap points) |
| Popover | S L | 1 | P InfoPopover |
| HoverCard | S P | 2 | P HoverDisclosure |
| Tooltip | S L P | 1 | |
| DropdownMenu | S L P | 1 | P Dropdown, P Menu, P MenuPanel |
| ContextMenu | S L P | 1 | |
| Menubar | S | 2 | desktop app menu on Windows and Linux |
| Command | S P | 1 | P CommandPalette, L EditorSlashMenu, P PickerList |
| FloatingPanel | L | 3 | |

## Navigation and layout

| Component | Src | Tier | Also covers |
|---|---|---|---|
| Tabs | S L P | 1 | P DockTabs, P PanelTabs (closable tabs), mdx Tabs |
| Accordion | S L | 1 | |
| Collapsible | S L P | 1 | P Fold, P CollapsibleSection, P DisclosureRow, P HelpFold, P Chevron |
| Breadcrumb | S L P | 1 | P Breadcrumbs (collapses to "…") |
| Pagination | S L | 2 | P Pager, P PageField |
| NavigationMenu | S | 2 | |
| Sidebar | S L P | 1 | L SideNav, L DraggableSideNav, P Rail, P NavList, P SidebarFrame, P NavColumn, P GroupHeader, P SessionRow, L Burger, L dashboard ConsoleNav |
| Section | L P | 1 | L dashboard Section, P RuledSection (titled run with a rule) |
| Resizable | S L P | 1 | L DraggablePanel, P ResizeHandle, P SplitPane |
| ScrollArea | S L | 1 | L ScrollShadow, L MaskShadow, L ProgressiveBlur |
| Separator | S L | 1 | L Divider |
| AspectRatio | S | 2 | |
| Carousel | S L | 3 | |
| Stepper | L P | 2 | L Steps, mdx Steps |
| Toc | L | 2 | L Anchor |
| SortableList | L | 2 | |
| TabBar | L | 2 | L mobile TabBar (bottom tab bar on phones) |
| Direction | S | 2 | RTL provider |

## Content

| Component | Src | Tier | Also covers |
|---|---|---|---|
| CodeBlock | S L P | 1 | L Highlighter, L Snippet |
| Diff | L P | 1 | L CodeDiff, L DiffStat, P DiffViewer |
| CodeEditor | L P | 2 | P WorkspaceFileEditor (the editing surface) |
| Markdown | L P | 1 | P MarkdownReader, P Prose, P StreamText (`streaming`), P block trailers, mdx Mdx |
| Mermaid | L P | 2 | |
| MathFormula | L P | 2 | |
| HtmlPreview | L | 2 | |
| LogView | P | 1 | S Terminal anatomy |
| FindBar | P | 2 | P FindField (query, "3/12", previous, next, match case, close) |
| EditableText | L | 2 | |
| Citation | L | 2 | |
| FileTree (docs) | mdx | 2 | covered by Tree |

## Chat and agent

shadcn/ui's AI components and the AI SDK Elements anatomy are the reference for the part names. Our current chat components are the capability floor.

| Component | Src | Tier | Also covers |
|---|---|---|---|
| MessageScroller | S L | 1 | L ChatList, L BackBottom (`MessageScrollerButton`), S Conversation |
| Message | S L P | 1 | L ChatItem, L EditableMessage, L EditableMessageList, L MessageModal, P MessageBubble, P ChannelBubble, P AssistantText |
| Bubble | S L | 1 | |
| PromptInput | L P | 1 | L ChatInputArea, L MessageInput, P Composer (`PromptInputBody`, `globalDrop`), P ToolbarTrigger, P MenuSelect (`PromptInputSelect`), P RecordButton and P MicrophoneMeter (`PromptInputSpeechButton`, `PromptInputSpeechStatus`) |
| Attachment | S P | 1 | |
| Reasoning | P | 1 | P ThinkingBlock |
| Tool | P | 1 | P ToolCallCard (`ToolHeader` with `type`, `state`, `title`) |
| Confirmation | P | 1 | P ApprovalBlock |
| Trace | S | 1 | P ActivityGroup, P WorkStepHeader |
| Plan | P | 2 | AI Elements Plan anatomy (`PlanHeader`, `PlanAction`, `PlanFooter`) |
| Questionnaire | S | 2 | a2ui choice and form |
| Marker | S | 2 | P TranscriptNote |
| Suggestions | L | 2 | L FollowUp |
| Context | L P | 1 | AI Elements Context (named after it; was ContextUsage): `ContextTrigger`, `ContextContent*`, `ContextInputUsage` / `OutputUsage` / `ReasoningUsage` / `CacheUsage`; L TokenTag, P ContextRing, P TokenDonut |
| ModelSelector | P | 1 | AI Elements ModelSelector (`ModelSelectorDialog`, `ModelSelectorLogoGroup`), P ModelSelect |
| SubagentChip | P | 2 | |
| Changes | P | 2 | P ChangesCard (the files a task touched) |
| ChatHeader | L | 2 | |

## App shell (desktop and web)

| Component | Src | Tier | Also covers |
|---|---|---|---|
| AppShell | L P | 1 | L dashboard ConsoleShell, L Header, P AppWindow, P PageFrame, P MobileTopBar, L mobile SafeArea |
| TitleBar | P | 1 | P WindowBand (drag region, window controls) |
| PageHeader | L P | 1 | L dashboard PageHeader / PageTabs / PageToolbar, L dashboard TitleWithTips, P PageHeader, P EntityHeader |
| Dock | P | 2 | P DockFrame (bottom or right panel with tabs), P PanelsToolbar (edge toggles) |
| FloatingBall | P | 3 | |

## Blocks (site only, composed from components)

shadcn/ui's Blocks and Lobe's `dashboard` and `awesome` subpaths become site **blocks**, not kit components: auth, settings page, console with metrics strip, filter sidebar, session list, chat screen, landing hero, bento grid, feature grid, logo marquee. Blocks are where the kit is proven on whole screens.

By name:

- **Lobe `dashboard`**: AuthLayout and AuthTools (auth), ChartGrid (console), FilterSidebar and FilterStrip (filter sidebar).
- **Lobe `awesome`**: Hero, LandingHero, LandingSection, Features, FeatureGrid, BentoGrid, LogoMarquee, CodeShowcase, InstallBanner, AgentSkillCard, Spotlight, SpotlightCard, TypewriterEffect, GradientButton, BottomGradientButton, and the backgrounds AuroraBackground, FluidGradient, Grainient and GridBackground. Giscus (comments embed) and Lobe `spline` (3D scene) are third-party embeds a landing page loads itself.
- **P**: file browser (FileBrowser, FilesFrame, TreePane, PreviewPane), settings dialog (PagedDialog), system check (Checklist), cleanup review (ReviewList), status page header (StatusStrip), sub-page bar (SubPageBar), dock start page (DockPicker), and the AlertDialog example "delete with impact list" (ImpactList).

## a2ui cards (tier 3) — pending, not started

Lobe's agent-output cards (WeatherCard, ReceiptCard, RecipeCard, EventCard, ComparisonTable) and our a2ui blocks (choice, form, steps, callout, chart, metrics, weather, clock, countdown, resources, mermaid) become one `a2ui` subpath built from kit components. The a2ui grammar in `packages/a2ui` stays as it is; only the renderer is rewritten. Nothing of the subpath exists yet: the app keeps its current a2ui renderer until it does.

## Stays in the app

These PenguinHarness components are product features, not kit components. The app and the sites rebuild them from kit components:

- **Machines**: AddMachine, MachineCard, MachineList, MachineStatus, MachineStepper, MachineToolbar, AwayCover, RetryStatus.
- **Models setup**: DefaultModelsDialog, ModelSetupGuide, ProviderLogo.
- **Problem report**: CrashBoundary, FailureText, ReportIssueAction, ReportHost, ReportDialog.
- **Launcher and desktop**: Launcher and LaunchGrid (the app grid is a product surface: Item, Button and Icon compose it), AppRow, AppIconShape, GlyphAppIcon and its artwork, UnfoldSurface, wallpaper layers.
- **Product rules and hosts**: CreateButtons, InstalledVersion, TodoNotice, UnsavedChangesHost, WorkspaceFileMenu, the agent mascot art, PenguinLogo.
- **Showcase**: Cover, CoverCard, ProductPage, ShowcaseCarousel, ShowcaseLayoutToggle, ShowcaseMark.
- **Site chrome**: the 23 `site/*` files and GitHubIcon (header, footer, nav, search, locale, theme, TOC, code cards). The kit site builds its own chrome from kit components.

Lobe exports that are not components either: `brand` (Lobe's own logos), `icons` (sign-in provider logos), `color` (colour scales, which become tokens), `hooks`, `i18n` and `utils`.

## Count

| Tier | Components |
|---|---|
| 1 | 69 |
| 2 | 48 |
| 3 | 7 |

The audit in ph-coverage.md added 9 rows: Link, Icon, Status and Section in tier 1; NumberInput, FindBar, Changes, Dock and TabBar in tier 2. Review round f1 split ClampedText (from Typography) and MetaLine (from EntityCard) into rows of their own, as the kit ships them, and moved Launcher to *Stays in the app*.
