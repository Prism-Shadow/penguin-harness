# Design the page before you build it

An app made only of rows, small text and grey lines works, and nobody wants to open it. An app with a dark banner across the top looks better for a minute and then stands in the way of the work. This page is how you get one that people want to use every day. The kit gives you the controls; the page's own face is your work, and nobody else does it.

## The note, written before the first line of code

Write `<Workspace>/<name>/DESIGN.md`, about thirty lines, in this order. Decide, don't list options.

1. **The person.** Who opens it, on what, in the middle of what? What do they want to know in the first three seconds, and what do they do most often?
2. **What the page does for them**, in two lists that both have to be filled:
   - _It works out_ what people would otherwise count or compare. Three of these: how many stand behind each filter, how many are left, how long until or since, how long something takes when only its start and end are known, which day of the week a date is, the largest, the usual value already filled in.
   - _It helps with the one that is open._ What does a person do with this thing, beside reading it? Name two controls that do it, and draw them into the first view: a stepper that works the amounts out for another number, a button that counts down the minutes named in the text, a tick for what is done, copy, the same again as last time, a warning when two of them collide.

   These make an app feel finished; decoration doesn't.

3. **What it is like.** Name three real things from this trade: a thing on its wall, in its drawer, in its hand. Take the one that would be wrong for any other app. From it come the order of the page, the shape of one record, its colors and the app's name. Take its order and proportions, not its material: no paper grain, no leather, no tape.
4. **Where its face sits.** One of the places below, the one that 3 leads to.
5. **The first view, drawn with characters**, once at 1280 × 800 and once at 390 × 780, with real words from real records and the text size at each. Write beside it at which pixel the work begins and how many records are seen.
6. **What somebody remembers** an hour later. One sentence. If it would fit an app for something else, go back to 3.

## Where its face sits

In the work, not above it. Take one, two at most:

- **in the order of the page**: it is laid out like the thing from 3, such as a wall of hooks, a strip of days, the columns of a ledger, a tray of slips. Then it needs hardly any color;
- **in the mark of each record**: what people look for first, drawn large in front of it;
- **in the one record that matters now**: the first row of the list, twice as large as the others and with more in it, on a ground of its own;
- **in the answer**: one figure or one sentence, very large, on the plain page;
- **in the tool**: the chart, the calendar, the plan of the room is the page, as wide as the window;
- **in the ground**: a whole column, or the sheet that is worked on, in one color.

**No banner.** A filled area across the top with a large name, a few facts and a picture, and the list under it, is what every generated page has. It says again what the first row says, and it pushes down what people came for.

**A page whose face sits elsewhere has no tinted panel.** A pale blue, green or cream box round the form, the sum or the text is the second thing that every generated page has. Space and size part things as well.

**Colors come from the thing in 3**, not from habit: deep green, brick red on cream, and dark blue with yellow are habits. Name the thing that each color is taken from. A page in one color and black can be the strongest.

**The face of the letters** is the app's own for nearly every app, in `font-semibold` or `font-bold` where it is large. `font-serif` belongs to what is read or was printed: a letter, a story, a poem. `font-mono` belongs to codes and numbers that are compared digit by digit.

## Work in sight

People choose an app by what they can do and see on its first view, before they press anything. `look.mjs` measures it and names what is wrong.

- **At 1280 × 800 the work begins in the upper 330 px**, on a phone in the upper half: rows, a chart, fields, the text one came to read. A chart is seen whole.
- **The whole width works.** A form or a list of facts that ends early has the next useful thing under it, such as what was entered last. Two things that belong together stand beside each other.
- **What is entered every day stands open on the page**, beside what it leads to: on a desktop next to each other, on a phone first. It is large enough for what goes into it, and **the filled button that sends it stands right under its last field**, never in the title row. The fields hold today, the last choice, the usual value. Short fields have their label beside them (`<Field orientation="horizontal">`), so that on a phone the button and the beginning of the answer are still in view. A dialog is for what is entered once in a while.
- **It opens on what waits for this person** (this month, still open, next), not on everything.
- **Up to six choices for a filter stand there as words with their counts** (`ToggleGroup`), one press each. A menu is for more. On a phone they take one line and slide sideways.
- **Rows are as low as their words.** Five whole rows at 1280 × 800 and three on a phone are the least. The facts of a row stand in one line with room between them (`flex flex-wrap gap-x-4`), not one under the other; sums stand at the end in a column of their own, `text-end tabular-nums`, at the same place in each row.
- **The one or two things done to a record are buttons in its row, an icon with its word, without a fill.** Where rows are ticked and dealt with together, or are pressed to open them, they need none. "…" holds only the rest, the bin never stands alone in each row.
- **A row is recognised without opening it**: its own first words on two lines rather than one cut off, when it was, how it stands, how many. What is the same in every row is said once, above: under a filter "open" no row says that it is open.
- **What is open begins with itself.** On a phone its name takes two lines at most, with no picture beside it, and what one came to read or do is seen under it.
- **A state is called what the person calls it.** A thing that is still to come isn't "in progress".
- **Examples are marked by one quiet line at the end of the list**, not by a box above it and not by a word in each name.
- **One extra at most stands over the list**, and it is one line high: a sum, a warning, or a strip of days. The others go beside the list or into the row they are about.

## What you have for it

Everything that is no control is yours: areas, fills, large type, drawings. Classes and SVG are enough.

**Size.** One thing on the page is really large: the name of what is open, or the figure people came for, `text-4xl` or `text-5xl`, on a phone `text-3xl`. Large figures are `font-semibold tabular-nums`. Names in a list are `text-lg font-medium` or larger, never the size of the line under them. Three sizes far apart are better than six close together.

**Grounds.** The page is one; `bg-surface` lies lower (a side column, a tray of facts). A ground of your own, if 4 asks for one, has a hex for light and one for dark, `bg-[#…] dark:bg-[#…]`; on a deep one put the class `dark` beside it, and the words and the kit's controls inside turn light by themselves. It holds something to work with. Round it with `rounded-2xl`, and leave out border and shadow. Rows inside it keep off its edge: `p-2` on the ground at least. A card inside a card is one too many.

**A page as high as the window**, where a list and what is open scroll by themselves, or a line stays at the bottom: leave out `PageFrame` and `ListDetail` and write the frame as the `detail` start does.

```tsx
<div className="flex h-dvh flex-col">
  <AppTitleRow title={t.name} />
  <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] md:grid-cols-[20rem_1fr]">
    <nav className="overflow-y-auto bg-surface p-4">…</nav>
    <main className="flex min-h-0 min-w-0 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto p-4 md:p-6">…</div>
      <div className="border-t p-4">…</div>
    </main>
  </div>
</div>
```

**The mark in front of a record** tells this record from the next one, not only its kind. Cover the names and look at the marks alone: can one still say which row is which? Take the first that fits:

1. The thing can be seen (a garment, a tool, a bird, a building, a face): its picture, or a drawing of it. People find it by that faster than by its name, and a page about such things without pictures looks empty.
2. People look for it by a day, a number or a place: that, large. A day only where the days differ and the day is what one looks for; else the date is a word in the line under the name.
3. Neither: no mark. The name begins the row, and the kind is a small colored icon or a word. A letter or the same block on several rows says nothing.

A mark is 48 to 64 px high, a plain fill or none, its words `text-2xl font-semibold tabular-nums leading-none` and `text-xs`.

**A drawing of the thing** is a component in `ui/art.tsx` that takes the record and draws it: small in the list, larger, about 160 px, where the record is open. `compositions/list-and-detail.tsx` holds one. Name the fields first that make two of them look different at 56 px: other colors, another shape, other parts, not another detail. If only a detail changes, it is no drawing of this record.

- 12 to 40 plain filled shapes in one `viewBox`, four to six colors as hex, chosen for this subject. No outline icon made large, no gradient, no text in it.
- Seen from one side (from above, or from the front), with one soft shadow: the same shape, moved a little, in black at 12 %.
- Things that lie together are turned and spread by a rule (`i * 137.5` degrees), not by a row of equal ones.
- It keeps its colors in dark mode; put it on a colored ground of its own.
- A `Button`, a `SidebarMenuButton` and a media slot make every SVG in them as small as an icon. Put the drawing straight into the `Item`, before its `ItemContent`: `<Item selected={…}><Drawing className="size-14 shrink-0 rounded-lg" />…`.

**The moment of work.** Think of the minute in which the app is really used: hands wet, on the phone, in a shop, at the end of a month. If the normal page is wrong for that minute, give it a view of its own: one thing, very large, one button.

## Is it good?

After the faults are repaired, open `wide.png` and `phone.png` again, put your note beside them, and answer in writing:

1. Cover the title and the words. Can one still say what the app is for, or could it be any app?
2. What is seen first? Is it what the person came for?
3. Where is it empty without a reason, and where are five things equally loud?
4. What can only be done or seen after a press, though it is done every day? Which of the five small things from the note are missing?
5. Would you choose this page over the best app you know for this? What does that one do better on this very view?

Then repair the two weakest answers, not the ten easiest, and look once more.
