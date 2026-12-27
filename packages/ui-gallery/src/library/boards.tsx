/**
 * The board each topic renders inside its frame: the component boards (src/library/boards/*)
 * and the Foundations boards (src/foundations/*). One entry per topic id; a test checks the
 * registry covers every topic.
 */
import type { ComponentType } from "react";
import { ColourBoard } from "../foundations/color";
import { SpacingBoard } from "../foundations/density";
import { FocusBoard } from "../foundations/focus";
import { HooksBoard } from "../foundations/hooks";
import { IconsBoard } from "../foundations/icons";
import { MotionBoard } from "../foundations/motion";
import { PacksBoard } from "../foundations/packs";
import { ShapeBoard } from "../foundations/shape";
import { TypeBoard } from "../foundations/typography";
import { AttachmentsBoard } from "./boards/attachments";
import { AvatarsBoard } from "./boards/avatars";
import { BadgesBoard } from "./boards/badges";
import { ButtonsBoard } from "./boards/buttons";
import { ChartsBoard } from "./boards/charts";
import { ContentBoard } from "./boards/content";
import { DataBoard } from "./boards/data";
import { DialogsBoard } from "./boards/dialogs";
import { DrivingBoard } from "./boards/driving";
import { EmptyBoard } from "./boards/empty";
import { FilesBoard } from "./boards/files";
import { EvolutionBoard, FloeBoard } from "./boards/floe";
import { SessionsBoard } from "./boards/sessions";
import { InputsBoard } from "./boards/inputs";
import { LayoutBoard } from "./boards/layout";
import { LoadingBoard } from "./boards/loading";
import { MachinesBoard } from "./boards/machines";
import { ModelsBoard } from "./boards/models";
import { NoticesBoard } from "./boards/notices";
import { PickersBoard } from "./boards/pickers";
import { ReportBoard } from "./boards/report";
import { RetryBoard } from "./boards/retry";
import { ShowcaseBoard } from "./boards/showcase";
import { SiteBoard } from "./boards/site";
import { StatusBoard } from "./boards/status";
import { StreamingBoard } from "./boards/streaming";
import { TabsBoard } from "./boards/tabs";
import { ToastsBoard } from "./boards/toasts";
import { TooltipsBoard } from "./boards/tooltips";
import type { LibraryPart } from "./frame";
import type { TopicId } from "./topics";

/** What a board is handed: the piece of it its frame opens alone, if any (frame.ts). */
export interface BoardProps {
  part?: LibraryPart;
}

export const BOARDS: Readonly<Record<TopicId, ComponentType<BoardProps>>> = {
  buttons: ButtonsBoard,
  inputs: InputsBoard,
  pickers: PickersBoard,
  toasts: ToastsBoard,
  notices: NoticesBoard,
  dialogs: DialogsBoard,
  tooltips: TooltipsBoard,
  tabs: TabsBoard,
  badges: BadgesBoard,
  empty: EmptyBoard,
  loading: LoadingBoard,
  streaming: StreamingBoard,
  charts: ChartsBoard,
  avatars: AvatarsBoard,
  site: SiteBoard,
  files: FilesBoard,
  content: ContentBoard,
  floe: FloeBoard,
  evolution: EvolutionBoard,
  sessions: SessionsBoard,
  layout: LayoutBoard,
  data: DataBoard,
  machines: MachinesBoard,
  models: ModelsBoard,
  status: StatusBoard,
  driving: DrivingBoard,
  retry: RetryBoard,
  report: ReportBoard,
  attachments: AttachmentsBoard,
  showcase: ShowcaseBoard,
  packs: PacksBoard,
  colour: ColourBoard,
  type: TypeBoard,
  shape: ShapeBoard,
  density: SpacingBoard,
  focus: FocusBoard,
  motion: MotionBoard,
  icons: IconsBoard,
  hooks: HooksBoard,
};
