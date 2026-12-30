/**
 * Settings › Chat & notifications: a live conversation on top that follows the page's choices, how
 * much of the work shows, how messages are sent, the round button at the edge, and the notice of a
 * finished task. Everything applies the moment it is touched and follows the account
 * (lib/account-sync).
 */
import { memo, startTransition, useOptimistic, useSyncExternalStore } from "react";
import {
  InsetGroupLabel,
  PictureChoice,
  PictureChoiceLabel,
  PictureChoiceMedia,
  PictureChoiceNote,
  PictureChoices,
  Segmented,
  SegmentedItem,
} from "@prismshadow/penguin-kit";
import {
  S,
  sendShortcutLabel,
  setSendShortcut,
  setSteerMode,
  setUploadOriginal,
  useSendShortcut,
  useSteerMode,
  useTheme,
  useUploadOriginal,
  type SendShortcut,
  type SteerMode,
} from "@prismshadow/penguin-web/internal";
import {
  launcherHiddenVersion,
  readLauncherHidden,
  subscribeLauncherHidden,
  writeLauncherHidden,
} from "@prismshadow/penguin-web/internal-hub";
import { CircleDotIcon, ImageIcon, RouteIcon, SendIcon, WrenchIcon } from "kubai-icons-react/line";
import { SettingsBlock, SettingsCard, SettingsRow, SettingsSwitchRow } from "../../settings-kit";
import { ContributedPart } from "../contributed";
import { SettingsFold } from "../fold";
import type { PageProps } from "../page";
import { NoticeCard } from "./notice";
import { ProcessPicture, type Process } from "./pictures";
import { ChatPreview } from "./preview";
import { T } from "./strings";

const PROCESS = ["compact", "standard", "expanded"] as const satisfies readonly Process[];
const SEND = ["enter", "mod-enter"] as const satisfies readonly SendShortcut[];

const processName = (value: Process): string =>
  value === "compact"
    ? S.settings.activityDisplayCompact
    : value === "standard"
      ? S.settings.activityDisplayStandard
      : S.settings.activityDisplayExpanded;

/** Whether the round button shows. Its own menu hides it too, so the page follows it. */
function useBall(): boolean {
  useSyncExternalStore(subscribeLauncherHidden, launcherHiddenVersion);
  return !readLauncherHidden();
}

/** The contributed parts this page places itself: where a conversation's web links open. */
export const PLACES: readonly string[] = ["browserLinks"];

/** Reads the choices for itself, as each card below does: a choice draws what shows it, not the page. */
const Preview = memo(function Preview() {
  const { activityDisplayMode } = useTheme();
  const send = useSendShortcut();
  const ball = useBall();
  return (
    <ChatPreview
      label={T.preview.describe({
        process: processName(activityDisplayMode),
        send: sendShortcutLabel(send),
        ball,
      })}
      sendKey={send}
      ball={ball}
    />
  );
});

const ProcessCard = memo(function ProcessCard() {
  const { activityDisplayMode, setActivityDisplayMode } = useTheme();
  // The picture lights up in the press's own frame; the conversation, which opens and closes its
  // steps, is drawn after it.
  const [shown, show] = useOptimistic(activityDisplayMode);
  return (
    <SettingsCard title={<span id="chat-process">{T.process}</span>}>
      <SettingsBlock anchor="activity-display" className="py-4">
        <PictureChoices
          value={shown}
          onValueChange={(next) =>
            startTransition(() => {
              show(next);
              setActivityDisplayMode(next);
            })
          }
          aria-labelledby="chat-process"
          className="grid-cols-3"
        >
          {PROCESS.map((value) => (
            <PictureChoice key={value} value={value}>
              <PictureChoiceMedia className="h-24">
                <ProcessPicture value={value} />
              </PictureChoiceMedia>
              <PictureChoiceLabel>
                {processName(value)}
                <PictureChoiceNote>{T.processNote[value]}</PictureChoiceNote>
              </PictureChoiceLabel>
            </PictureChoice>
          ))}
        </PictureChoices>
      </SettingsBlock>
    </SettingsCard>
  );
});

const SendRow = memo(function SendRow() {
  const sendsWith = useSendShortcut();
  return (
    <SettingsRow
      anchor="send-shortcut"
      icon={SendIcon}
      label={S.settings.sendShortcut}
      labelId="chat-send"
      description={S.settings.sendShortcutInfo(sendShortcutLabel("mod-enter"))}
    >
      {(describedBy) => (
        <Segmented
          size="sm"
          aria-labelledby="chat-send"
          aria-describedby={describedBy}
          value={sendsWith}
          onValueChange={(next) => setSendShortcut(next as SendShortcut)}
        >
          {SEND.map((value) => (
            <SegmentedItem key={value} value={value}>
              {sendShortcutLabel(value)}
            </SegmentedItem>
          ))}
        </Segmented>
      )}
    </SettingsRow>
  );
});

/** Where a message goes while the Agent runs. Its line says what the chosen way does. */
const SteerRow = memo(function SteerRow() {
  const mode = useSteerMode();
  const ways: Record<SteerMode, [name: string, does: string]> = {
    steer: [S.chat.steerModeSteer, S.chat.steerModeSteerHint],
    followup: [S.chat.steerModeFollowUp, S.chat.steerModeFollowUpHint],
    interrupt: [S.chat.steerModeInterrupt, S.chat.steerModeInterruptHint],
  };
  return (
    <SettingsRow
      anchor="send-mode"
      icon={RouteIcon}
      label={S.chat.steerModeLabel}
      labelId="chat-send-mode"
      description={ways[mode][1]}
    >
      {(describedBy) => (
        <Segmented
          size="sm"
          aria-labelledby="chat-send-mode"
          aria-describedby={describedBy}
          value={mode}
          onValueChange={(next) => setSteerMode(next as SteerMode)}
        >
          {Object.entries(ways).map(([value, [name]]) => (
            <SegmentedItem key={value} value={value}>
              {name}
            </SegmentedItem>
          ))}
        </Segmented>
      )}
    </SettingsRow>
  );
});

const OriginalRow = memo(function OriginalRow() {
  return (
    <SettingsSwitchRow
      anchor="upload-original"
      icon={ImageIcon}
      label={S.chat.uploadOriginal}
      description={S.chat.uploadOriginalInfo}
      checked={useUploadOriginal()}
      onChange={setUploadOriginal}
    />
  );
});

const BallRow = memo(function BallRow() {
  return (
    <SettingsSwitchRow
      anchor="launcher"
      icon={CircleDotIcon}
      label={S.settings.launcher}
      description={S.settings.launcherInfo}
      checked={useBall()}
      onChange={(shown) => writeLauncherHidden(!shown)}
    />
  );
});

const NamesCard = memo(function NamesCard() {
  const { toolAliases, setToolAliases } = useTheme();
  const [shown, show] = useOptimistic(toolAliases);
  return (
    <SettingsCard>
      <SettingsSwitchRow
        anchor="tool-aliases"
        icon={WrenchIcon}
        label={S.settings.toolAliases}
        description={S.settings.toolAliasesInfo}
        checked={shown}
        onChange={(next) =>
          startTransition(() => {
            show(next);
            setToolAliases(next);
          })
        }
      />
    </SettingsCard>
  );
});

export function ChatPage({ model }: PageProps) {
  return (
    <>
      <InsetGroupLabel className="-mb-4">{T.preview.title}</InsetGroupLabel>
      <Preview />
      <ProcessCard />
      <SettingsCard>
        <SendRow />
        <SteerRow />
        <OriginalRow />
        <BallRow />
      </SettingsCard>
      <ContributedPart page="chat" name="browserLinks" model={model} />
      <NoticeCard />
      <SettingsFold id="chat-more" title={S.settingsPage.more} holds={S.settings.toolAliases}>
        <NamesCard />
      </SettingsFold>
    </>
  );
}
