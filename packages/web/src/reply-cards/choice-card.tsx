/**
 * A choice: the question and its answers. One answer fills the message box at the press; several
 * are ticked and filled with the card's one button. A few short answers are a row of buttons,
 * anything longer a list. Once the reply has been answered the card shows the answer and takes no
 * more; "Other…" empties the box for the person's own words.
 */
import { useId, useMemo, useState } from "react";
import { PencilLineIcon } from "lucide-react";
import { choiceFillText, parseChoicePick } from "@prismshadow/a2ui";
import type { A2uiChoice } from "@prismshadow/a2ui";
import {
  Button,
  CardContent,
  CardFooter,
  FieldError,
  OptionList,
  OptionListDescription,
  OptionListItem,
  OptionListTitle,
  ToggleGroup,
  ToggleGroupItem,
} from "@prismshadow/penguin-kit";
import { useA2uiActions } from "./actions";
import { InlineText, Recommended, ReplyCard, shortOptions, useWords } from "./card";
import { useA2uiDraft } from "./draft";

/** The row for an answer of the person's own. Options go by their place, so no label can be it. */
const OTHER = "other";

const NONE: readonly string[] = [];

/** The ticks worth keeping across a reload, by the options' places. */
const persistPicks = (picked: readonly string[]) => (picked.length > 0 ? [...picked] : null);

function restorePicks(spec: A2uiChoice, saved: unknown): readonly string[] {
  if (!Array.isArray(saved)) return NONE;
  return spec.options.flatMap(({ label }) => (saved.includes(label) ? [label] : []));
}

export function ChoiceCard({ spec }: { spec: A2uiChoice }) {
  const { interactive, answeredWith, fill, lang } = useA2uiActions();
  const words = useWords();
  const titleId = useId();
  const multiple = spec.multiple === true;
  const [ticked, setTicked] = useA2uiDraft<readonly string[]>(
    (saved) => (multiple ? restorePicks(spec, saved) : NONE),
    multiple ? persistPicks : never,
  );
  /** The button was pressed with nothing ticked. */
  const [asked, setAsked] = useState(false);
  const [picked, setPicked] = useState<readonly string[]>(NONE);
  const answered = useMemo(
    () => (interactive || answeredWith === undefined ? null : parseChoicePick(spec, answeredWith)),
    [spec, interactive, answeredWith],
  );
  const labels = answered ?? (multiple ? ticked : picked);
  const value = spec.options.flatMap(({ label }, i) => (labels.includes(label) ? [String(i)] : []));

  const pick = (places: readonly string[]) => {
    if (multiple) {
      setTicked(() =>
        spec.options.flatMap(({ label }, i) => (places.includes(String(i)) ? [label] : [])),
      );
      return;
    }
    const place = places.at(-1);
    // Pressing the picked answer again fills it again: the box may have been emptied since.
    const label = place === undefined ? picked[0] : spec.options[Number(place)]?.label;
    setPicked(label === undefined ? NONE : [label]);
    fill(label === undefined ? "" : choiceFillText(spec, [label], lang));
  };
  const other = () => {
    setPicked(NONE);
    fill("");
  };

  const title = <InlineText text={spec.question} />;
  if (!multiple && shortOptions(spec.options, 4, 20)) {
    return (
      <ReplyCard kind="choice" title={title} titleId={titleId}>
        <CardContent>
          <ToggleGroup
            variant="outline"
            value={value}
            onValueChange={pick}
            disabled={!interactive}
            aria-labelledby={titleId}
            className="flex-wrap"
          >
            {spec.options.map((option, i) => (
              <ToggleGroupItem key={option.label} value={String(i)}>
                <InlineText text={option.label} />
                <Recommended option={option} />
              </ToggleGroupItem>
            ))}
            {spec.allowOther === true && interactive && (
              <Button variant="ghost" onClick={other}>
                {words.other}
              </Button>
            )}
          </ToggleGroup>
        </CardContent>
      </ReplyCard>
    );
  }
  return (
    <ReplyCard kind="choice" title={title} titleId={titleId}>
      <OptionList
        multiple={multiple}
        value={value}
        onValueChange={(places) => (places.includes(OTHER) ? other() : pick(places))}
        disabled={!interactive}
        aria-labelledby={titleId}
      >
        {spec.options.map((option, i) => (
          <OptionListItem key={option.label} value={String(i)}>
            <OptionListTitle>
              <InlineText text={option.label} />
              <Recommended option={option} />
            </OptionListTitle>
            {option.description !== undefined && (
              <OptionListDescription>
                <InlineText text={option.description} />
              </OptionListDescription>
            )}
          </OptionListItem>
        ))}
        {spec.allowOther === true && !multiple && (
          <OptionListItem value={OTHER} icon={<PencilLineIcon />}>
            <OptionListTitle className="text-muted-foreground">{words.other}</OptionListTitle>
          </OptionListItem>
        )}
      </OptionList>
      {multiple && interactive && (
        <CardFooter className="gap-2">
          <Button
            size="sm"
            onClick={() => {
              setAsked(ticked.length === 0);
              if (ticked.length > 0) fill(choiceFillText(spec, [...ticked], lang));
            }}
          >
            {words.fill}
          </Button>
          {spec.allowOther === true && (
            <Button size="sm" variant="ghost" onClick={other}>
              {words.other}
            </Button>
          )}
          <FieldError>{asked && ticked.length === 0 ? words.pickOne : undefined}</FieldError>
        </CardFooter>
      )}
    </ReplyCard>
  );
}

/** A single pick has filled the box already: nothing to keep. */
const never = () => null;
