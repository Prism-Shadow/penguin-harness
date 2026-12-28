# Design the page before you build it

An app made only of rows, small text and grey lines works, and nobody wants to open it. This page is how you get one that people want to use. The kit gives you the controls; the page's own face is your work, and nobody else does it.

## The note, written before the first line of code

Write `<Workspace>/<name>/DESIGN.md`, about thirty lines, in this order. Decide, don't list options.

1. **The person.** Who opens it, on what, in the middle of what? What do they want to know in the first three seconds, and what do they do most often?
2. **What the page works out for them.** Five small things that the records already hold and that people would otherwise count, compare or remember: how many stand behind each filter, how many are left, how long until or since, the largest, the usual value already filled in, the same again. Pick those that this person would miss. They make an app feel finished; decoration doesn't.
3. **What it is like.** Name three real things from this trade: a thing on its wall, in its drawer, in its hand. Take the one that would be wrong for any other app. From it come the order of the page, the shape of one record, and the app's name. Take its order and proportions, not its material: no paper grain, no leather, no tape.
4. **The first view, drawn with characters**, once at 1280 × 800 and once at 390 × 780, with real words from real records and the text size at each. What people come for begins in the upper third.
5. **The look.** One area with a color of its own (its hex for light and for dark), the face for names (`font-serif` or the app's own), and what is drawn, from which fields of the record.
6. **What somebody remembers** an hour later. One sentence. If it would fit an app for something else, go back to 3.

## Work in sight

People choose an app by what they can do and see on its first view, before they press anything.

- **What is entered every day stands open on the page**, beside what it leads to: on a desktop next to each other, on a phone first. A button that opens a dialog is for what happens once in a while. The fields hold today, the last choice, the usual value.
- **It opens on what waits for this person** (this month, still open, next), not on everything.
- **Up to six choices for a filter stand there as words with their counts** (`ToggleGroup`), one press each. A menu is for more. On a phone they take one line and slide sideways.
- **The one or two things done to a record are buttons with words in its row.** "…" holds only the rest, the bin never stands alone in each row.
- **A row is recognised without opening it**: its own first words on two lines rather than one cut off, when it was, how it stands, how many. What is the same in every row is said once, above.
- **A state is called what the person calls it.** A thing that is still to come isn't "in progress".

## What you have for it

Everything that is no control is yours: areas, fills, large type, drawings. Classes and SVG are enough.

**Size.** One thing on the page is really large: the name of what is open, or the figure people came for, `text-4xl` or `text-5xl`, on a phone `text-3xl`. Names may be `font-serif`; large figures look steadier in the app's own face, `font-semibold tabular-nums`. Names in a list are `text-lg font-medium` or larger, never the size of the line under them. Three sizes far apart are better than six close together.

**Grounds.** The page is one; `bg-surface` lies lower (a side column, a tray of facts); one area has its own color. A pale one: `bg-[#f3e3c3] dark:bg-[#3b2f1b]`. A deep one: `<section className="dark bg-[#20303c] text-foreground">`; with `dark` on it the kit's controls inside turn light by themselves. Round it with `rounded-2xl`, and leave out border and shadow. A card inside a card is one too many.

**The mark in front of a record.** Put there what people look for, as a block of its own: a figure, a day, a letter, a small drawing. `flex size-14 shrink-0 flex-col items-center justify-center rounded-xl bg-surface text-2xl font-semibold tabular-nums leading-none`. The same icon in front of every row says nothing.

**A drawing made from the record.** Not one picture for the app, but a component in `ui/art.tsx` that takes the record and draws it, so that each looks different: small in the list, larger where the record is open. `compositions/list-and-detail.tsx` and `compositions/lead.tsx` each hold one.

- 12 to 40 plain filled shapes in one `viewBox`, four to six colors as hex, chosen for this subject. No outline icon made large, no gradient, no text in it.
- Seen from one side (from above, or from the front), with one soft shadow: the same shape, moved a little, in black at 12 %.
- Things that lie together are turned and spread by a rule (`i * 137.5` degrees), not by a row of equal ones.
- It keeps its colors in dark mode; put it on a colored ground of its own.
- A `Button`, a `SidebarMenuButton` and a media slot make every SVG in them as small as an icon. Put the drawing straight into the `Item`, before its `ItemContent`: `<Item selected={…}><Drawing className="size-14 shrink-0 rounded-lg" />…`.
- Look at it alone at 64 pixels: is it still that thing? If the subject has no picture, let the figures draw: a bar for each day, a dot for each record, a ring that fills.

**Room.** The idea serves the work. At 1280 the colored area or the picture takes a quarter of the height, a third at most; on a phone at most 240 px with its longest name in it (drop what the rows say again, put the picture beside the name), so that the first two records are seen under it. Where the list is the work, at least five records show at 1280. The width is used: facts stand beside the thing, not in one thin column with half the window empty.

**The moment of work.** Think of the minute in which the app is really used: hands wet, on the phone, in a shop, at the end of a month. If the normal page is wrong for that minute, give it a view of its own: one thing, very large, one button.

## Is it good?

After the faults are repaired, open `wide.png` and `phone.png` again, put your note beside them, and answer in writing:

1. Cover the title. Can one still say what the app is for?
2. What is seen first? Is it what the person came for?
3. Where is it empty without a reason, and where are five things equally loud?
4. What can only be done or seen after a press, though it is done every day? Which of the five small things from the note are missing?
5. Would you choose this page over the best app you know for this? What does that one do better on this very view?

Then repair the two weakest answers, not the ten easiest, and look once more.
