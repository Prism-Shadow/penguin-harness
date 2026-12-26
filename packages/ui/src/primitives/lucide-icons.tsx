/**
 * Named line-icon components for `@prismshadow/penguin-ui/icons`.
 *
 * Every icon delegates directly to `GlyphIcon` and `ICONS[key]`, so each mark renders in all
 * four theme sets (line, duotone, Octicon, 16x16 pixel) with `--ui-icon-stroke` and optional
 * `filled` / `decor` props, and no SVG path string is ever duplicated outside `ICONS`.
 *
 * Both `<Name>Icon` (matching `lucide-react`'s `*Icon` exports and the web app's wordless-mark
 * guard) and bare Lucide aliases (`Plus`, `Search`, `Settings`, `Trash2`, …) are exported.
 */
import type { ReactElement } from "react";
import type { IconDecorRole } from "../components/icons/glyph-icon/glyph-icon";
import { GlyphIcon } from "../components/icons/glyph-icon/glyph-icon";
import { ICONS } from "../components/icons/icons";
import type { IconName } from "../components/icons/icons";

export { ICON_GAP, ICON_SIZE } from "../icon-scale";
export { GlyphIcon as IconGlyph } from "../components/icons/glyph-icon/glyph-icon";
export type { IconDecorRole };

export interface NamedIconProps {
  size?: number;
  className?: string;
  filled?: boolean;
  decor?: IconDecorRole;
}

export type NamedIcon = ((props: NamedIconProps) => ReactElement) & { displayName?: string };

function createGlyph(key: IconName, displayName: string): NamedIcon {
  const Icon = ({ size, className, filled, decor }: NamedIconProps) => (
    <GlyphIcon
      d={ICONS[key]}
      {...(size !== undefined ? { size } : {})}
      {...(className !== undefined ? { className } : {})}
      {...(filled !== undefined ? { filled } : {})}
      {...(decor !== undefined ? { decor } : {})}
    />
  );
  Icon.displayName = displayName;
  return Icon;
}

// --- Objects and places ---------------------------------------------------------------------
export const BotIcon = createGlyph("robot", "BotIcon");
export const RobotIcon = BotIcon;
export const Bot = BotIcon;

export const BotPairIcon = createGlyph("robotPair", "BotPairIcon");
export const RobotPairIcon = BotPairIcon;

export const BotPlusIcon = createGlyph("robotPlus", "BotPlusIcon");
export const RobotPlusIcon = BotPlusIcon;

export const UserIcon = createGlyph("user", "UserIcon");
export const User = UserIcon;

export const CircleUserIcon = createGlyph("userCircle", "CircleUserIcon");
export const UserCircleIcon = CircleUserIcon;
export const CircleUser = CircleUserIcon;

export const UserPlusIcon = createGlyph("userPlus", "UserPlusIcon");
export const UserPlus = UserPlusIcon;

export const UsersIcon = createGlyph("users", "UsersIcon");
export const Users = UsersIcon;

export const BrainIcon = createGlyph("brain", "BrainIcon");
export const Brain = BrainIcon;

export const EyeIcon = createGlyph("eye", "EyeIcon");
export const Eye = EyeIcon;

export const EyeOffIcon = createGlyph("eyeOff", "EyeOffIcon");
export const EyeOff = EyeOffIcon;

export const CpuIcon = createGlyph("chip", "CpuIcon");
export const ChipIcon = CpuIcon;
export const Cpu = CpuIcon;

export const ServerIcon = createGlyph("server", "ServerIcon");
export const Server = ServerIcon;

export const MonitorIcon = createGlyph("monitor", "MonitorIcon");
export const Monitor = MonitorIcon;

export const HardDriveIcon = createGlyph("hardDrive", "HardDriveIcon");
export const HardDrive = HardDriveIcon;

export const KeyboardIcon = createGlyph("keyboard", "KeyboardIcon");
export const Keyboard = KeyboardIcon;

export const KeyboardChevronDownIcon = createGlyph(
  "keyboardChevronDown",
  "KeyboardChevronDownIcon",
);
export const KeyboardChevronUpIcon = createGlyph("keyboardChevronUp", "KeyboardChevronUpIcon");

export const TrophyIcon = createGlyph("trophy", "TrophyIcon");
export const Trophy = TrophyIcon;

export const SquareTerminalIcon = createGlyph("terminalWindow", "SquareTerminalIcon");
export const TerminalWindowIcon = SquareTerminalIcon;
export const SquareTerminal = SquareTerminalIcon;

export const TerminalIcon = createGlyph("terminalPrompt", "TerminalIcon");
export const TerminalPromptIcon = TerminalIcon;
export const Terminal = TerminalIcon;

export const Building2Icon = createGlyph("building", "Building2Icon");
export const BuildingIcon = Building2Icon;
export const Building2 = Building2Icon;

export const DoorOpenIcon = createGlyph("doorOpen", "DoorOpenIcon");
export const DoorOpen = DoorOpenIcon;

export const BookOpenIcon = createGlyph("bookOpen", "BookOpenIcon");
export const BookOpen = BookOpenIcon;

export const GlobeIcon = createGlyph("globe", "GlobeIcon");
export const Globe = GlobeIcon;

export const HouseIcon = createGlyph("house", "HouseIcon");
export const HomeIcon = HouseIcon;
export const House = HouseIcon;
export const Home = HouseIcon;

export const PuzzleIcon = createGlyph("puzzle", "PuzzleIcon");
export const Puzzle = PuzzleIcon;

export const WebhookIcon = createGlyph("fishHook", "WebhookIcon");
export const FishHookIcon = WebhookIcon;
export const Webhook = WebhookIcon;

export const WandSparklesIcon = createGlyph("wand", "WandSparklesIcon");
export const WandIcon = WandSparklesIcon;
export const WandSparkles = WandSparklesIcon;

export const HandIcon = createGlyph("hand", "HandIcon");
export const Hand = HandIcon;

export const SettingsIcon = createGlyph("gear", "SettingsIcon");
export const GearIcon = SettingsIcon;
export const Settings = SettingsIcon;

export const PinIcon = createGlyph("pin", "PinIcon");
export const Pin = PinIcon;

export const StarIcon = createGlyph("star", "StarIcon");
export const Star = StarIcon;

export const WrenchIcon = createGlyph("wrench", "WrenchIcon");
export const Wrench = WrenchIcon;

export const PlugIcon = createGlyph("plug", "PlugIcon");
export const Plug = PlugIcon;

export const UnplugIcon = createGlyph("plugLifted", "UnplugIcon");
export const PlugLiftedIcon = UnplugIcon;
export const Unplug = UnplugIcon;

export const KeyIcon = createGlyph("key", "KeyIcon");
export const Key = KeyIcon;

export const KeyOffIcon = createGlyph("keyOff", "KeyOffIcon");

export const ShieldAlertIcon = createGlyph("shieldAlert", "ShieldAlertIcon");
export const ShieldAlert = ShieldAlertIcon;

export const ShieldHalfIcon = createGlyph("shieldHalf", "ShieldHalfIcon");
export const ShieldHalf = ShieldHalfIcon;

export const ShieldCheckIcon = createGlyph("shieldCheck", "ShieldCheckIcon");
export const ShieldCheck = ShieldCheckIcon;

export const ShieldOffIcon = createGlyph("shieldOff", "ShieldOffIcon");
export const ShieldOff = ShieldOffIcon;

export const DatabaseIcon = createGlyph("database", "DatabaseIcon");
export const Database = DatabaseIcon;

export const GaugeIcon = createGlyph("gauge", "GaugeIcon");
export const Gauge = GaugeIcon;

export const TargetIcon = createGlyph("target", "TargetIcon");
export const Target = TargetIcon;

export const TargetArrowIcon = createGlyph("targetArrow", "TargetArrowIcon");

export const CoinsIcon = createGlyph("coin", "CoinsIcon");
export const CoinIcon = CoinsIcon;
export const Coins = CoinsIcon;

export const CircleDollarSignIcon = createGlyph("dollarCircle", "CircleDollarSignIcon");
export const DollarCircleIcon = CircleDollarSignIcon;
export const CircleDollarSign = CircleDollarSignIcon;

export const LightbulbIcon = createGlyph("lightbulb", "LightbulbIcon");
export const Lightbulb = LightbulbIcon;

export const BellIcon = createGlyph("bell", "BellIcon");
export const Bell = BellIcon;

export const ZapIcon = createGlyph("zap", "ZapIcon");
export const Zap = ZapIcon;

export const SunIcon = createGlyph("sun", "SunIcon");
export const Sun = SunIcon;

export const MoonIcon = createGlyph("moon", "MoonIcon");
export const Moon = MoonIcon;

export const SunriseIcon = createGlyph("sunrise", "SunriseIcon");
export const Sunrise = SunriseIcon;

// --- Time -----------------------------------------------------------------------------------
export const ClockIcon = createGlyph("clock", "ClockIcon");
export const Clock = ClockIcon;

export const ClockCompactIcon = createGlyph("clockCompact", "ClockCompactIcon");

export const HistoryIcon = createGlyph("history", "HistoryIcon");
export const History = HistoryIcon;

export const CalendarIcon = createGlyph("calendar", "CalendarIcon");
export const Calendar = CalendarIcon;

export const AlarmClockIcon = createGlyph("alarmClock", "AlarmClockIcon");
export const AlarmClock = AlarmClockIcon;

export const HourglassIcon = createGlyph("hourglass", "HourglassIcon");
export const Hourglass = HourglassIcon;

// --- Files and data -------------------------------------------------------------------------
export const FileIcon = createGlyph("file", "FileIcon");
export const File = FileIcon;

export const FilePlusIcon = createGlyph("filePlus", "FilePlusIcon");
export const FilePlus = FilePlusIcon;

export const PenLineIcon = createGlyph("penLine", "PenLineIcon");
export const PenLine = PenLineIcon;

export const PencilIcon = createGlyph("pencil", "PencilIcon");
export const Pencil = PencilIcon;

export const FolderIcon = createGlyph("folder", "FolderIcon");
export const Folder = FolderIcon;

export const FolderPlusIcon = createGlyph("folderPlus", "FolderPlusIcon");
export const FolderPlus = FolderPlusIcon;

export const FolderOpenIcon = createGlyph("folderOpen", "FolderOpenIcon");
export const FolderOpen = FolderOpenIcon;

export const UploadGlyphIcon = createGlyph("upload", "UploadGlyphIcon");
export const UploadIcon = UploadGlyphIcon;
export const Upload = UploadGlyphIcon;

export const DownloadGlyphIcon = createGlyph("download", "DownloadGlyphIcon");
export const DownloadIcon = DownloadGlyphIcon;
export const Download = DownloadGlyphIcon;

export const ArrowUpFromLineIcon = createGlyph("arrowUpFromLine", "ArrowUpFromLineIcon");
export const ArrowUpFromLine = ArrowUpFromLineIcon;

export const ArrowDownToLineIcon = createGlyph("arrowDownToLine", "ArrowDownToLineIcon");
export const ArrowDownToLine = ArrowDownToLineIcon;

export const ArrowUpDownIcon = createGlyph("arrowUpDown", "ArrowUpDownIcon");
export const ArrowUpDown = ArrowUpDownIcon;

export const CopyIcon = createGlyph("copy", "CopyIcon");
export const Copy = CopyIcon;

export const ClipboardIcon = createGlyph("clipboard", "ClipboardIcon");
export const Clipboard = ClipboardIcon;

export const PaperclipIcon = createGlyph("paperclip", "PaperclipIcon");
export const Paperclip = PaperclipIcon;

export const CheckGlyphIcon = createGlyph("check", "CheckGlyphIcon");
export const CheckIcon = CheckGlyphIcon;
export const Check = CheckGlyphIcon;

export const ArchiveIcon = createGlyph("archive", "ArchiveIcon");
export const Archive = ArchiveIcon;

export const ArchiveRestoreIcon = createGlyph("archiveRestore", "ArchiveRestoreIcon");
export const ArchiveRestore = ArchiveRestoreIcon;

export const Trash2Icon = createGlyph("trash", "Trash2Icon");
export const TrashIcon = Trash2Icon;
export const Trash2 = Trash2Icon;

export const MoreHorizontalIcon = createGlyph("ellipsis", "MoreHorizontalIcon");
export const EllipsisIcon = MoreHorizontalIcon;
export const MoreHorizontal = MoreHorizontalIcon;

export const QuoteIcon = createGlyph("quote", "QuoteIcon");
export const Quote = QuoteIcon;

export const WrapTextIcon = createGlyph("wrapText", "WrapTextIcon");
export const WrapText = WrapTextIcon;

export const AlignLeftIcon = createGlyph("textLines", "AlignLeftIcon");
export const TextLinesIcon = AlignLeftIcon;
export const AlignLeft = AlignLeftIcon;

export const HashIcon = createGlyph("hash", "HashIcon");
export const Hash = HashIcon;

export const PercentIcon = createGlyph("percent", "PercentIcon");
export const Percent = PercentIcon;

export const CopyrightIcon = createGlyph("copyright", "CopyrightIcon");

// --- Messages and actions -------------------------------------------------------------------
export const MessageSquarePlusIcon = createGlyph("messagePlus", "MessageSquarePlusIcon");
export const MessagePlusIcon = MessageSquarePlusIcon;
export const MessageSquarePlus = MessageSquarePlusIcon;

export const MessageCircleTextIcon = createGlyph("bubbleLines", "MessageCircleTextIcon");
export const BubbleLinesIcon = MessageCircleTextIcon;

export const SendIcon = createGlyph("paperPlane", "SendIcon");
export const PaperPlaneIcon = SendIcon;
export const Send = SendIcon;

export const PlaneIcon = createGlyph("airplane", "PlaneIcon");
export const AirplaneIcon = PlaneIcon;

export const ExternalLinkIcon = createGlyph("externalLink", "ExternalLinkIcon");
export const ExternalLink = ExternalLinkIcon;

export const LogInIcon = createGlyph("signIn", "LogInIcon");
export const SignInIcon = LogInIcon;
export const LogIn = LogInIcon;

export const LogOutIcon = createGlyph("signOut", "LogOutIcon");
export const SignOutIcon = LogOutIcon;
export const LogOut = LogOutIcon;

export const Link2Icon = createGlyph("chainLink", "Link2Icon");
export const ChainLinkIcon = Link2Icon;
export const LinkIcon = Link2Icon;
export const Link2 = Link2Icon;

export const CodeIcon = createGlyph("angleBrackets", "CodeIcon");
export const AngleBracketsIcon = CodeIcon;
export const Code = CodeIcon;

export const RefreshCwIcon = createGlyph("refresh", "RefreshCwIcon");
export const RefreshIcon = RefreshCwIcon;
export const RefreshCw = RefreshCwIcon;

export const RotateCwIcon = createGlyph("rotateCw", "RotateCwIcon");
export const RotateCw = RotateCwIcon;

export const RotateCcwIcon = createGlyph("rotateCcw", "RotateCcwIcon");
export const RotateCcw = RotateCcwIcon;

export const PlusGlyphIcon = createGlyph("plus", "PlusGlyphIcon");
export const PlusIcon = PlusGlyphIcon;
export const Plus = PlusGlyphIcon;

export const MinusIcon = createGlyph("minus", "MinusIcon");
export const Minus = MinusIcon;

export const XIcon = createGlyph("cross", "XIcon");
export const CrossIcon = XIcon;
export const X = XIcon;

export const MicIcon = createGlyph("microphone", "MicIcon");
export const MicrophoneIcon = MicIcon;
export const Mic = MicIcon;

export const Volume2Icon = createGlyph("speaker", "Volume2Icon");
export const SpeakerIcon = Volume2Icon;
export const Volume2 = Volume2Icon;

export const PlayIcon = createGlyph("play", "PlayIcon");
export const Play = PlayIcon;

export const PauseIcon = createGlyph("pause", "PauseIcon");
export const Pause = PauseIcon;

export const SearchIcon = createGlyph("search", "SearchIcon");
export const Search = SearchIcon;

export const Undo2Icon = createGlyph("undo", "Undo2Icon");
export const UndoIcon = Undo2Icon;
export const Undo2 = Undo2Icon;

export const ImageIcon = createGlyph("image", "ImageIcon");
export const PictureIcon = ImageIcon;

export const SlidersVerticalIcon = createGlyph("sliders", "SlidersVerticalIcon");
export const SlidersIcon = SlidersVerticalIcon;
export const SlidersVertical = SlidersVerticalIcon;

export const SparkleIcon = createGlyph("sparkle", "SparkleIcon");
export const Sparkle = SparkleIcon;

export const SparklesIcon = createGlyph("sparkles", "SparklesIcon");
export const Sparkles = SparklesIcon;

// --- Direction ------------------------------------------------------------------------------
export const ArrowLeftIcon = createGlyph("arrowLeft", "ArrowLeftIcon");
export const ArrowLeft = ArrowLeftIcon;

export const ChevronLeftIcon = createGlyph("chevronLeft", "ChevronLeftIcon");
export const ChevronLeft = ChevronLeftIcon;

export const ChevronRightIcon = createGlyph("chevronRight", "ChevronRightIcon");
export const ChevronRight = ChevronRightIcon;

export const ChevronDownIcon = createGlyph("chevronDown", "ChevronDownIcon");
export const ChevronDown = ChevronDownIcon;

export const ChevronUpIcon = createGlyph("chevronUp", "ChevronUpIcon");
export const ChevronUp = ChevronUpIcon;

export const ChevronsDownUpIcon = createGlyph("chevronsDownUp", "ChevronsDownUpIcon");
export const ChevronsDownUp = ChevronsDownUpIcon;

export const PanelLeftCloseIcon = createGlyph("chevronLeftPipe", "PanelLeftCloseIcon");
export const ChevronLeftPipeIcon = PanelLeftCloseIcon;
export const PanelLeftClose = PanelLeftCloseIcon;

export const PanelLeftOpenIcon = createGlyph("chevronRightPipe", "PanelLeftOpenIcon");
export const ChevronRightPipeIcon = PanelLeftOpenIcon;
export const PanelLeftOpen = PanelLeftOpenIcon;

export const ArrowLeftCenteredIcon = createGlyph("arrowLeftCentered", "ArrowLeftCenteredIcon");

export const ArrowRightIcon = createGlyph("arrowRightCentered", "ArrowRightIcon");
export const ArrowRightCenteredIcon = ArrowRightIcon;
export const ArrowRight = ArrowRightIcon;

export const ArrowUpIcon = createGlyph("arrowUp", "ArrowUpIcon");
export const ArrowUp = ArrowUpIcon;

export const ArrowDownIcon = createGlyph("arrowDown", "ArrowDownIcon");
export const ArrowDown = ArrowDownIcon;

export const ArrowUpRightIcon = createGlyph("arrowUpRight", "ArrowUpRightIcon");
export const ArrowUpRight = ArrowUpRightIcon;

export const LetterMArrowIcon = createGlyph("letterMArrow", "LetterMArrowIcon");

// --- Layout ---------------------------------------------------------------------------------
export const PanelBottomIcon = createGlyph("panelBottom", "PanelBottomIcon");
export const PanelBottom = PanelBottomIcon;

export const PanelRightIcon = createGlyph("panelRight", "PanelRightIcon");
export const PanelRight = PanelRightIcon;

export const PanelLeftIcon = createGlyph("panelLeft", "PanelLeftIcon");
export const PanelLeft = PanelLeftIcon;

export const PanelLeftTextIcon = createGlyph("panelLeftText", "PanelLeftTextIcon");

export const RectangleHorizontalIcon = createGlyph("rectangle", "RectangleHorizontalIcon");
export const RectangleIcon = RectangleHorizontalIcon;

export const RectangleCheckIcon = createGlyph("rectangleCheck", "RectangleCheckIcon");

export const SquareIcon = createGlyph("square", "SquareIcon");
export const Square = SquareIcon;

export const SquareStackIcon = createGlyph("squareStack", "SquareStackIcon");

export const AnvilIcon = createGlyph("anvil", "AnvilIcon");

export const AppWindowIcon = createGlyph("appWindow", "AppWindowIcon");
export const AppWindow = AppWindowIcon;

export const SquareArrowOutUpRightIcon = createGlyph("boxArrowOut", "SquareArrowOutUpRightIcon");
export const BoxArrowOutIcon = SquareArrowOutUpRightIcon;

export const LayoutPanelTopIcon = createGlyph("tiles", "LayoutPanelTopIcon");
export const TilesIcon = LayoutPanelTopIcon;

export const LayoutDashboardIcon = createGlyph("dashboard", "LayoutDashboardIcon");
export const DashboardIcon = LayoutDashboardIcon;
export const LayoutDashboard = LayoutDashboardIcon;

export const LayoutGridIcon = createGlyph("layoutGrid", "LayoutGridIcon");
export const LayoutGrid = LayoutGridIcon;

export const LayoutListIcon = createGlyph("layoutList", "LayoutListIcon");
export const LayoutList = LayoutListIcon;

export const Maximize2Icon = createGlyph("cornersOut", "Maximize2Icon");
export const CornersOutIcon = Maximize2Icon;
export const Maximize2 = Maximize2Icon;

export const Minimize2Icon = createGlyph("cornersIn", "Minimize2Icon");
export const CornersInIcon = Minimize2Icon;
export const Minimize2 = Minimize2Icon;

export const NetworkIcon = createGlyph("network", "NetworkIcon");
export const Network = NetworkIcon;

export const GitBranchIcon = createGlyph("gitBranch", "GitBranchIcon");
export const GitBranch = GitBranchIcon;

export const KanbanIcon = createGlyph("kanban", "KanbanIcon");
export const Kanban = KanbanIcon;

export const BarChart3Icon = createGlyph("barChart", "BarChart3Icon");
export const BarChartIcon = BarChart3Icon;
export const BarChart3 = BarChart3Icon;

export const MenuIcon = createGlyph("menu", "MenuIcon");

export const SlidersHorizontalIcon = createGlyph("slidersHorizontal", "SlidersHorizontalIcon");
export const SlidersHorizontal = SlidersHorizontalIcon;

// --- Status ---------------------------------------------------------------------------------
export const InfoIcon = createGlyph("info", "InfoIcon");
export const Info = InfoIcon;

export const AlertCircleIcon = createGlyph("alertCircle", "AlertCircleIcon");
export const AlertCircle = AlertCircleIcon;

export const HelpCircleIcon = createGlyph("helpCircle", "HelpCircleIcon");
export const HelpCircle = HelpCircleIcon;

export const AlertTriangleIcon = createGlyph("triangleAlert", "AlertTriangleIcon");
export const TriangleAlertIcon = AlertTriangleIcon;
export const AlertTriangle = AlertTriangleIcon;

export const CheckCircle2Icon = createGlyph("checkCircle", "CheckCircle2Icon");
export const CheckCircleIcon = CheckCircle2Icon;
export const CheckCircle2 = CheckCircle2Icon;

export const XCircleIcon = createGlyph("xCircle", "XCircleIcon");
export const XCircle = XCircleIcon;

export const StopCircleIcon = createGlyph("stopCircle", "StopCircleIcon");
export const StopCircle = StopCircleIcon;

export const MinimizeIcon = createGlyph("compress", "MinimizeIcon");
export const CompressIcon = MinimizeIcon;

export const ActivityIcon = createGlyph("pulse", "ActivityIcon");
export const PulseIcon = ActivityIcon;
export const Activity = ActivityIcon;
