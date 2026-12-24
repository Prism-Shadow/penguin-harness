/**
 * Settings › Chat & notifications: a live conversation on top that follows the page's choices, how
 * much of the work shows, the key that sends, the round button at the edge, and the notice of a
 * finished task. Everything applies the moment it is touched and follows the account
 * (lib/account-sync).
 */
import { memo, startTransition, useOptimistic, useSyncExternalStore } from "react";
import { InsetGroupLabel } from "@prismshadow/penguin-kit";
import {
  S,
  sendShortcutLabel,
  setSendShortcut,
  useSendShortcut,
  useTheme,
  type SendShortcut,
} from "@prismshadow/penguin-web/internal";
import {
  launcherHiddenVersion,
  readLauncherHidden,
  subscribeLauncherHidden,
  writeLauncherHidden,
} from "@prismshadow/penguin-web/internal-hub";
import { CircleDotIcon, WrenchIcon } from "kubai-icons-react/line";
import { PictureChoice, PictureChoices } from "../../picture-choice";
import { SettingsBlock, SettingsCard, SettingsSwitchRow } from "../../settings-kit";
import { ContributedPart } from "../contributed";
import { SettingsFold } from "../fold";
import type { PageProps } from "../page";
import { NoticeCard } from "./notice";
import { ProcessPicture, SendPicture, type Process } from "./pictures";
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
          onChange={(next) =>
            startTransition(() => {
              show(next);
              setActivityDisplayMode(next);
            })
          }
          labelledBy="chat-process"
          className="grid-cols-3"
        >
          {PROCESS.map((value) => (
            <PictureChoice
              key={value}
              value={value}
              name={processName(value)}
              note={T.processNote[value]}
              className="h-24 bg-background"
            >
              <ProcessPicture value={value} />
            </PictureChoice>
          ))}
        </PictureChoices>
      </SettingsBlock>
    </SettingsCard>
  );
});

const SendCard = memo(function SendCard() {
  return (
    <SettingsCard title={<span id="chat-send">{S.settings.sendShortcut}</span>}>
      <SettingsBlock anchor="send-shortcut" className="py-4">
        <PictureChoices
          value={useSendShortcut()}
          onChange={setSendShortcut}
          labelledBy="chat-send"
          className="@min-[20rem]:grid-cols-2"
        >
          {SEND.map((value) => (
            <PictureChoice
              key={value}
              value={value}
              name={T.sendBy(sendShortcutLabel(value))}
              className="h-24 bg-background"
            >
              <SendPicture value={value} />
            </PictureChoice>
          ))}
        </PictureChoices>
      </SettingsBlock>
    </SettingsCard>
  );
});

const BallCard = memo(function BallCard() {
  return (
    <SettingsCard>
      <SettingsSwitchRow
        anchor="launcher"
        icon={CircleDotIcon}
        label={S.settings.launcher}
        description={S.settings.launcherInfo}
        checked={useBall()}
        onChange={(shown) => writeLauncherHidden(!shown)}
      />
    </SettingsCard>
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
      <SendCard />
      <BallCard />
      <ContributedPart page="chat" name="browserLinks" model={model} />
      <NoticeCard />
      <SettingsFold id="chat-more" title={S.settingsPage.more} holds={S.settings.toolAliases}>
        <NamesCard />
      </SettingsFold>
    </>
  );
}
