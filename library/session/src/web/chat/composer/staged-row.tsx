/** What goes with the message, at the top of the box: pictures, sounds and files, then the chips. */
import { memo, type ReactNode } from "react";
import { AnchorIcon, FileTextIcon } from "lucide-react";
import type { AgentSummary, ModelInfo } from "@prismshadow/penguin-server/api";
import type { IconRef, SkillMetadataItem } from "@prismshadow/penguin-library-plugin/types";
import {
  AgentAvatar,
  AttachmentGroup,
  AttachmentMedia,
  ImageLightbox,
  ImageLightboxContent,
  ImageLightboxTrigger,
  PromptInputHeader,
  Spinner,
} from "@prismshadow/penguin-kit";
import {
  S,
  agentDisplayName,
  formatBytes,
  localizedShortText,
  useAgentAvatarSrc,
  useAuth,
  useLocale,
  type AttachmentTray,
  type ComposerReference,
  type TrayImage,
  type TraySnapshot,
} from "@prismshadow/penguin-web/internal";
import { ModelMark, SkillIcon, modelLabel } from "@prismshadow/penguin-web/internal-hub";

import { AudioTile } from "../audio-tile";
import { GoalIcon } from "../goal-use";
import type { PromptMode } from "../prompt-modes";
import { ReferenceChip } from "../reference-chip";
import { ComposerChip } from "./chip";
import { StagedTile, trayStatus } from "./staged-files";

/** A mode's mark: the plugin's own icon, or the hook mark when it brings none. */
export const modeIcon = (icon: IconRef | undefined, size: number): ReactNode =>
  icon === undefined ? <AnchorIcon /> : <SkillIcon icon={icon} size={size} className="shrink-0" />;

/** A staged picture; once it is ready it opens as it will be sent, at full size. */
function Picture({ image: { thumbUrl, fullUrl } }: { image: TrayImage }) {
  const thumbnail = <img src={thumbUrl ?? undefined} alt={S.chat.imageAlt} />;
  return (
    <AttachmentMedia
      variant={thumbUrl === null ? "icon" : "image"}
      // It fills its tile, as tall as a file's beside it.
      className="aspect-auto h-11 w-20 rounded-[inherit]"
    >
      {thumbUrl === null ? (
        <Spinner />
      ) : fullUrl === null ? (
        thumbnail
      ) : (
        <ImageLightbox>
          <ImageLightboxTrigger className="size-full">{thumbnail}</ImageLightboxTrigger>
          <ImageLightboxContent src={fullUrl} alt={S.chat.imageAlt} />
        </ImageLightbox>
      )}
    </AttachmentMedia>
  );
}

export const StagedRow = memo(function StagedRow({
  tray,
  staged: { images, audio, files },
  goalPicker,
  modes,
  agent,
  agentsMachineId,
  model,
  picked,
  skills,
  references,
  actions,
}: {
  tray: AttachmentTray;
  staged: TraySnapshot;
  /** The budget's button in the goal's chip; null while goal mode is off. */
  goalPicker: ReactNode;
  /** The modes that are on. */
  modes: readonly PromptMode[];
  /** Where `/agent` sends the message. */
  agent: AgentSummary | null;
  agentsMachineId: string | null;
  /** The model `/model` goes on with. */
  model: ModelInfo | null;
  /** The names of the Skills picked, out of `skills`. */
  picked: readonly string[];
  skills: readonly SkillMetadataItem[];
  references: readonly ComposerReference[];
  actions: {
    backToText: () => void;
    leaveGoal: () => void;
    switchOff: (mode: string) => void;
    dropPick: () => void;
    dropSkill: (name: string) => void;
    dropReference: (index: number) => void;
  };
}) {
  const { locale } = useLocale();
  const { uploadLimits } = useAuth();
  const avatarSrc = useAgentAvatarSrc();
  /** A press that takes its own button away gives the keyboard back to the text. */
  const then = (act: () => void) => () => {
    act();
    actions.backToText();
  };
  const remove = (id: string) => then(() => tray.remove(id));
  const retry = (id: string) => then(() => tray.retry(id));
  const hasChips =
    goalPicker !== null ||
    modes.length + picked.length + references.length > 0 ||
    agent !== null ||
    model !== null;
  return (
    // Empty, it is no part of the box, which is one line again. Its rows come and go at once,
    // fading in: the box's top edge travels, and nothing is laid out again on the way.
    <PromptInputHeader className="gap-0 py-0">
      {images.length + audio.length + files.length > 0 && (
        <AttachmentGroup showNewest className="mt-1.5 w-full animate-in pt-2 fade-in-0">
          {images.map((image) => (
            <StagedTile
              key={image.id}
              status={trayStatus(image, uploadLimits.imageMaxMb, retry(image.id))}
              media={<Picture image={image} />}
              removeLabel={S.chat.removeImage}
              onRemove={remove(image.id)}
            />
          ))}
          {audio.map((clip) => (
            <AudioTile
              key={clip.id}
              name={clip.name}
              src={clip.src}
              size={formatBytes(clip.size)}
              className="rounded-lg"
              onRemove={remove(clip.id)}
            />
          ))}
          {files.map((file) => (
            <StagedTile
              key={file.id}
              status={trayStatus(file, uploadLimits.attachmentMaxMb, retry(file.id))}
              media={
                <AttachmentMedia variant="icon">
                  <FileTextIcon />
                </AttachmentMedia>
              }
              title={file.name}
              size={formatBytes(file.size)}
              removeLabel={`${S.chat.removeFile} ${file.name}`}
              onRemove={remove(file.id)}
            />
          ))}
        </AttachmentGroup>
      )}
      {hasChips && (
        <div className="mt-2.5 flex w-full min-w-0 animate-in flex-wrap items-center gap-1.5 fade-in-0">
          {goalPicker !== null && (
            <ComposerChip
              label={S.chat.goalMode}
              icon={<GoalIcon />}
              tooltip={S.chat.goalModeDesc}
              removeLabel={S.chat.goalRemove}
              onRemove={then(actions.leaveGoal)}
              control={goalPicker}
            />
          )}
          {modes.map(({ name, title, description, icon }) => (
            <ComposerChip
              key={name}
              label={title}
              icon={modeIcon(icon, 14)}
              tooltip={description}
              removeLabel={S.chat.switchOff(title)}
              onRemove={then(() => actions.switchOff(name))}
            />
          ))}
          {agent !== null && (
            <ComposerChip
              label={agent.agentId}
              mono
              icon={
                <AgentAvatar
                  id={agent.agentId}
                  size={14}
                  className="shrink-0 rounded-sm"
                  src={avatarSrc(agent.agentId, agentsMachineId)}
                />
              }
              tooltip={S.chat.handoffTargetTitle(agentDisplayName(agent))}
              removeLabel={S.chat.handoffRemove}
              onRemove={then(actions.dropPick)}
            />
          )}
          {model !== null && (
            <ComposerChip
              label={modelLabel(model)}
              icon={
                <ModelMark
                  ink
                  provider={model.provider}
                  modelId={model.modelId}
                  name={modelLabel(model)}
                  className="size-3.5 shrink-0"
                />
              }
              tooltip={S.chat.modelSwitchTargetTitle(modelLabel(model))}
              removeLabel={S.chat.modelSwitchRemove}
              onRemove={then(actions.dropPick)}
            />
          )}
          {picked.map((name) => {
            const skill = skills.find((s) => s.name === name);
            return (
              <ComposerChip
                key={name}
                label={name}
                mono
                icon={<SkillIcon icon={skill?.icon} size={14} className="shrink-0" />}
                {...(skill && { tooltip: localizedShortText(locale, skill) })}
                removeLabel={`${S.chat.skillRemove} ${name}`}
                onRemove={then(() => actions.dropSkill(name))}
              />
            );
          })}
          {references.map((reference, i) => (
            <ReferenceChip
              key={i}
              reference={reference}
              onRemove={then(() => actions.dropReference(i))}
            />
          ))}
        </div>
      )}
    </PromptInputHeader>
  );
});
